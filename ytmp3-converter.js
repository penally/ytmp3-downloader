const path = require('path');
const fs = require('fs');
const { v4: uuidv4 } = require('uuid');
const crypto = require('crypto');
const https = require('https');
const http = require('http');
const axios = require('axios');

class FFmpegConverter {
  constructor() {
    this.outputDir = path.join(__dirname, 'output');
    this.fileTrackerPath = path.join(__dirname, 'file-tracker.json');
    this.activeDownloads = new Map();
    this.fileTracker = this.loadFileTracker();
    this.ensureOutputDir();
  }

  setProcessLimits(command) {
    return command;
  }

  optimizeForLowMemory(command) {
    command.addOption('-avoid_negative_ts', 'make_zero');
    command.addOption('-strict', 'experimental');
    return command;
  }

  getUltraLightweightSettings() {
    return {
      video: {
        codec: 'libx264',
        preset: 'ultrafast',
        crf: '35',
        resolution: '320x180',
        pix_fmt: 'yuv420p',
        threads: '1',
        gop: '60',
        keyint_min: '60',
        sc_threshold: '0'
      },
      audio: {
        codec: 'aac',
        bitrate: '48k',
        channels: '2'
      },
      buffer: {
        bufsize: '256k',
        maxrate: '256k',
        muxing_queue: '128'
      }
    };
  }

  forceMemoryCleanup() {
    if (global.gc) {
      global.gc();
      console.log('🧹 Forced garbage collection');
    }
    
    const memUsage = process.memoryUsage();
    console.log(`📊 Memory usage: RSS: ${Math.round(memUsage.rss / 1024 / 1024)}MB, Heap: ${Math.round(memUsage.heapUsed / 1024 / 1024)}MB`);
  }

  checkMemoryUsage() {
    const memUsage = process.memoryUsage();
    const rssMB = memUsage.rss / 1024 / 1024;
    const heapMB = memUsage.heapUsed / 1024 / 1024;
    
    console.log(`📊 Current memory: RSS: ${Math.round(rssMB)}MB, Heap: ${Math.round(heapMB)}MB`);
    
    if (rssMB > 6000 || heapMB > 1000) {
      console.log('⚠️ High memory usage detected, forcing cleanup...');
      this.forceMemoryCleanup();
      return false;
    }
    return true;
  }

  shouldUseUltraLightweight() {
    const memUsage = process.memoryUsage();
    const rssMB = memUsage.rss / 1024 / 1024;
    const heapMB = memUsage.heapUsed / 1024 / 1024;
    
    return rssMB > 5000 || heapMB > 800;
  }

  escapeMetadata(value) {
    if (!value) return '';
    const escaped = value.toString().replace(/"/g, '\\"');
    return `"${escaped}"`;
  }

  ensureOutputDir() {
    if (!fs.existsSync(this.outputDir)) {
      fs.mkdirSync(this.outputDir, { recursive: true });
    }
  }

  loadFileTracker() {
    try {
      if (fs.existsSync(this.fileTrackerPath)) {
        const data = fs.readFileSync(this.fileTrackerPath, 'utf8');
        return JSON.parse(data);
      }
    } catch (error) {
      console.error('Error loading file tracker:', error);
    }
    return {};
  }

  saveFileTracker() {
    try {
      fs.writeFileSync(this.fileTrackerPath, JSON.stringify(this.fileTracker, null, 2));
    } catch (error) {
      console.error('Error saving file tracker:', error);
    }
  }

  trackFile(fileName, hash = null) {
    this.fileTracker[fileName] = {
      createdAt: Date.now(),
      path: path.join(this.outputDir, fileName),
      hash: hash
    };
    this.saveFileTracker();
  }

  untrackFile(fileName) {
    if (this.fileTracker[fileName]) {
      delete this.fileTracker[fileName];
      this.saveFileTracker();
    }
  }

  generateFileHash(metadata) {
    const hashInput = `${metadata.title || ''}-${metadata.artist || ''}-${metadata.album || ''}`.toLowerCase().trim();
    return crypto.createHash('md5').update(hashInput).digest('hex');
  }

  findExistingFile(metadata) {
    const fileHash = this.generateFileHash(metadata);
    
    for (const [fileName, fileInfo] of Object.entries(this.fileTracker)) {
      if (fileInfo.hash === fileHash && fs.existsSync(fileInfo.path)) {
        console.log(`🎯 Found existing file in cache: ${fileName}`);
        return {
          fileName: fileName,
          filePath: fileInfo.path,
          fromCache: true
        };
      }
    }
    
    return null;
  }

  async convertToMp3(audioUrl, metadata = {}) {
    const existingFile = this.findExistingFile(metadata);
    if (existingFile) {
      return {
        success: true,
        outputPath: existingFile.filePath,
        fileName: existingFile.fileName,
        metadata: metadata,
        fromCache: true
      };
    }

    return this.convertWithEzconv(audioUrl, metadata)
      .catch(ezconvErr => {
        console.log('❌ ezconv failed:', ezconvErr.error || ezconvErr.message);
        return this.downloadAudioStream(audioUrl, metadata);
      });
  }

  getActiveDownloads() {
    const downloads = [];
    for (const [id, download] of this.activeDownloads) {
      downloads.push({
        id,
        fileName: download.fileName,
        songTitle: download.metadata?.title || 'Unknown',
        artist: download.metadata?.artist || 'Unknown',
        fileSize: download.contentLength || 0,
        downloadedBytes: download.bytesDownloaded || 0,
        avgSpeed: download.avgSpeed || 0,
        peakSpeed: download.peakSpeed || 0,
        eta: download.eta || 0,
        progress: download.progress || 0,
        startTime: download.startTime,
        status: download.status || 'downloading'
      });
    }
    return downloads;
  }

  async fetchEzconvToken() {
    try {
      console.log('🔑 Fetching ezconv token...');
      
      const response = await axios.post('https://ezconv.com/api/token', {}, {
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Accept': 'application/json',
          'Content-Type': 'application/json',
          'Accept-Encoding': 'gzip, deflate, br'
        },
        timeout: 10000,
        validateStatus: function (status) {
          return status >= 200 && status < 300;
        }
      });

      console.log(`🔑 Token response status: ${response.status}`);
      console.log(`🔑 Token response data: ${JSON.stringify(response.data)}`);
      
      if (response.data && response.data.token) {
        console.log('✅ ezconv token fetched successfully');
        return response.data.token;
      } else {
        console.log('❌ ezconv token response missing token field');
        throw new Error('No token in response');
      }
    } catch (err) {
      if (err.response) {
        console.log(`❌ ezconv token request failed with status: ${err.response.status}`);
        console.log(`❌ ezconv token response data: ${JSON.stringify(err.response.data)}`);
        throw new Error(`Token request failed with status ${err.response.status}: ${JSON.stringify(err.response.data)}`);
      } else if (err.request) {
        console.log(`❌ ezconv token request error: ${err.message}`);
        throw new Error(`Token request failed: ${err.message}`);
      } else {
        console.log(`❌ ezconv token error: ${err.message}`);
        throw new Error(`Token fetch error: ${err.message}`);
      }
    }
  }

  async convertWithEzconv(audioUrl, metadata = {}) {
    return new Promise(async (resolve, reject) => {
      try {
        console.log('🎵 Starting ezconv conversion...');
        console.log(`🎵 Audio URL: ${audioUrl}`);
        console.log(`🎵 Metadata: ${JSON.stringify(metadata)}`);
        
        const urlForEzconv = metadata.originalYouTubeUrl || audioUrl;
        console.log(`🎵 Using URL for ezconv: ${urlForEzconv}`);
        
        const outputFileName = `${uuidv4()}.mp3`;
        const outputPath = path.join(this.outputDir, outputFileName);
        const downloadId = uuidv4();

        const token = await this.fetchEzconvToken();
        console.log(`🔑 Using token: ${token.substring(0, 10)}...`);

        const downloadInfo = {
          id: downloadId,
          fileName: outputFileName,
          metadata: metadata,
          contentLength: 0,
          bytesDownloaded: 0,
          avgSpeed: 0,
          peakSpeed: 0,
          eta: 0,
          progress: 0,
          startTime: Date.now(),
          status: 'converting'
        };
        this.activeDownloads.set(downloadId, downloadInfo);

        const postData = JSON.stringify({
          url: urlForEzconv,
          token: token,
          quality: 128,
          startT: 0,
          endT: 0,
          trim: false
        });

        console.log('📤 Sending conversion request to ezconv...');
        console.log(`📤 Request URL: https://ds3.ezsrv.net/api/convert`);
        console.log(`📤 Request headers:`, {
          'Content-Type': 'application/json',
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Accept': 'application/json'
        });
        console.log(`📤 Request body:`, {
          url: urlForEzconv,
          token: token.substring(0, 20) + '...',
          quality: 128,
          startT: 0,
          endT: 0,
          trim: false
        });
        console.log(`📤 Full request data: ${JSON.stringify({
          url: urlForEzconv,
          token: token,
          quality: 128,
          startT: 0,
          endT: 0,
          trim: false
        })}`);

        const response = await axios.post('https://ds3.ezsrv.net/api/convert', {
          url: urlForEzconv,
          token: token,
          quality: 128,
          startT: 0,
          endT: 0,
          trim: false
        }, {
          headers: {
            'Content-Type': 'application/json',
            'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
            'Accept': 'application/json'
          },
          timeout: 30000,
          validateStatus: function (status) {
            return status >= 200 && status < 300; // default
          }
        });

        console.log(`📥 ezconv conversion response status: ${response.status}`);
        console.log(`📥 ezconv conversion response headers:`, response.headers);
        console.log(`📥 ezconv conversion response data: ${JSON.stringify(response.data)}`);
        console.log(`📥 ezconv conversion response data type:`, typeof response.data);
        console.log(`📥 ezconv conversion response data keys:`, Object.keys(response.data || {}));
        
        if (response.data.url && response.data.status === 'done') {
          console.log('✅ ezconv conversion successful!');
          console.log(`📥 Download URL: ${response.data.url}`);
          console.log(`📥 Title: ${response.data.title}`);
          
          downloadInfo.status = 'downloading';
          
          if (response.data.title && !metadata.title) {
            metadata.title = response.data.title;
          }
          this.downloadConvertedFile(response.data.url, outputPath, downloadId, metadata)
            .then(() => {
              console.log('✅ ezconv file download completed');
              this.activeDownloads.delete(downloadId);
          resolve({
            success: true,
            outputPath: outputPath,
            fileName: outputFileName,
            metadata: metadata,
                fromCache: false,
                format: 'mp3'
              });
            })
            .catch(downloadErr => {
              console.log(`❌ ezconv download failed: ${downloadErr.message}`);
              this.activeDownloads.delete(downloadId);
              reject({
                success: false,
                error: `Download failed: ${downloadErr.message}`,
                metadata: metadata
              });
            });
        } else {
          console.log(`❌ ezconv conversion failed: ${response.data.error || response.data.status || 'Unknown error'}`);
          this.activeDownloads.delete(downloadId);
          reject({
            success: false,
            error: `Conversion failed: ${response.data.error || response.data.status || 'Unknown error'}`,
            metadata: metadata
          });
        }

      } catch (err) {
        if (err.response) {
          console.log(`❌ ezconv conversion request failed with status: ${err.response.status}`);
          console.log(`❌ ezconv conversion response data: ${JSON.stringify(err.response.data)}`);
          reject({
            success: false,
            error: `ezconv conversion failed with status ${err.response.status}: ${JSON.stringify(err.response.data)}`,
            metadata: metadata
          });
        } else if (err.request) {
          console.log(`❌ ezconv conversion request error: ${err.message}`);
          reject({
            success: false,
            error: `ezconv conversion request failed: ${err.message}`,
            metadata: metadata
          });
        } else {
          console.log(`❌ ezconv conversion error: ${err.message}`);
          reject({
            success: false,
            error: `ezconv conversion failed: ${err.message}`,
            metadata: metadata
          });
        }
      }
    });
  }

  async downloadConvertedFile(downloadUrl, outputPath, downloadId, metadata) {
    try {
      console.log('📥 Starting ezconv file download...');
      console.log(`📥 Download URL: ${downloadUrl}`);
      console.log(`📥 Output path: ${outputPath}`);
      
      const downloadInfo = this.activeDownloads.get(downloadId);
      const startTime = Date.now();
      
      const response = await axios({
        method: 'GET',
        url: downloadUrl,
        responseType: 'stream',
        timeout: 60000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
        }
      });

      console.log(`📥 ezconv download response status: ${response.status}`);
      const contentLength = parseInt(response.headers['content-length']) || 0;
      console.log(`📥 ezconv download content length: ${contentLength} bytes`);
      
      if (downloadInfo) {
        downloadInfo.contentLength = contentLength;
      }

      const file = fs.createWriteStream(outputPath, {
        highWaterMark: 64 * 1024,
        autoClose: true
      });

      let bytesDownloaded = 0;
      let lastPercentage = -1;

      response.data.on('data', (chunk) => {
        bytesDownloaded += chunk.length;
        
        if (downloadInfo && contentLength > 0) {
          const percentage = Math.round((bytesDownloaded / contentLength) * 100);
          const downloadedMB = Math.round(bytesDownloaded / 1024 / 1024 * 100) / 100;
          const totalMB = Math.round(contentLength / 1024 / 1024 * 100) / 100;
          
          const currentTime = Date.now();
          const totalTime = (currentTime - startTime) / 1000;
          const avgSpeedMBps = totalTime > 0 ? Math.round((bytesDownloaded / 1024 / 1024) / totalTime * 100) / 100 : 0;
          const remainingBytes = contentLength - bytesDownloaded;
          const eta = avgSpeedMBps > 0 ? Math.round((remainingBytes / 1024 / 1024) / avgSpeedMBps) : 0;
          
          downloadInfo.bytesDownloaded = bytesDownloaded;
          downloadInfo.avgSpeed = avgSpeedMBps;
          downloadInfo.eta = eta;
          downloadInfo.progress = percentage;
          
          if (percentage !== lastPercentage && percentage % 25 === 0 && percentage > 0) {
            console.log(`📥 ezconv download progress: ${percentage}% (${downloadedMB}MB/${totalMB}MB) @ ${avgSpeedMBps}MB/s`);
            lastPercentage = percentage;
          }
        }
      });

      response.data.pipe(file);

      return new Promise((resolve, reject) => {
        file.on('finish', () => {
          console.log('✅ ezconv download stream ended');
          const fileHash = this.generateFileHash(metadata);
          this.trackFile(path.basename(outputPath), fileHash);
          resolve();
        });

        file.on('error', (err) => {
          console.log(`❌ ezconv file write error: ${err.message}`);
          reject(new Error(`File write failed: ${err.message}`));
        });

        response.data.on('error', (err) => {
          console.log(`❌ ezconv download stream error: ${err.message}`);
          reject(new Error(`Download stream failed: ${err.message}`));
        });
      });

    } catch (err) {
      if (err.response) {
        console.log(`❌ ezconv download request failed with status: ${err.response.status}`);
        throw new Error(`Download failed with status ${err.response.status}`);
      } else if (err.request) {
        console.log(`❌ ezconv download request error: ${err.message}`);
        throw new Error(`Download request failed: ${err.message}`);
      } else {
        console.log(`❌ ezconv download error: ${err.message}`);
        throw new Error(`Download failed: ${err.message}`);
      }
    }
  }


  async downloadAudioStream(audioUrl, metadata = {}) {
    return new Promise((resolve, reject) => {
      const outputFileName = `${uuidv4()}.webm`;
      const outputPath = path.join(this.outputDir, outputFileName);
      const downloadId = uuidv4();

      const protocol = audioUrl.startsWith('https:') ? https : http;
      
      const file = fs.createWriteStream(outputPath, {
        highWaterMark: 64 * 1024,
        autoClose: true
      });
      
      let downloadCompleted = false;
      let bytesDownloaded = 0;
      const startTime = Date.now();
      
      const downloadInfo = {
        id: downloadId,
        fileName: outputFileName,
        metadata: metadata,
        contentLength: 0,
        bytesDownloaded: 0,
        avgSpeed: 0,
        peakSpeed: 0,
        eta: 0,
        progress: 0,
        startTime: startTime,
        status: 'downloading'
      };
      this.activeDownloads.set(downloadId, downloadInfo);

      const requestOptions = {
        timeout: 30000,
        headers: {
          'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36',
          'Accept': '*/*',
          'Accept-Encoding': 'gzip, deflate, br',
          'Connection': 'keep-alive'
        }
      };

      const request = protocol.get(audioUrl, requestOptions, (response) => {
        const contentLength = parseInt(response.headers['content-length']) || 0;
        
        downloadInfo.contentLength = contentLength;
        let lastPercentage = -1;
        let lastUpdateTime = Date.now();
        let lastBytesForSpeed = 0;
        let peakSpeed = 0;
        
        response.on('data', (chunk) => {
          bytesDownloaded += chunk.length;
          
          if (contentLength > 0) {
            const percentage = Math.round((bytesDownloaded / contentLength) * 100);
            const downloadedMB = Math.round(bytesDownloaded / 1024 / 1024 * 100) / 100;
            const totalMB = Math.round(contentLength / 1024 / 1024 * 100) / 100;
            
            const currentTime = Date.now();
            const timeDiff = (currentTime - lastUpdateTime) / 1000;
            const bytesDiff = bytesDownloaded - lastBytesForSpeed;
            const speedMBps = timeDiff > 0 ? Math.round((bytesDiff / 1024 / 1024) / timeDiff * 100) / 100 : 0;
            
            if (speedMBps > peakSpeed) {
              peakSpeed = speedMBps;
            }
            const totalTime = (currentTime - startTime) / 1000;
            const avgSpeedMBps = totalTime > 0 ? Math.round((bytesDownloaded / 1024 / 1024) / totalTime * 100) / 100 : 0;
            const remainingBytes = contentLength - bytesDownloaded;
            const eta = avgSpeedMBps > 0 ? Math.round((remainingBytes / 1024 / 1024) / avgSpeedMBps) : 0;
            
            downloadInfo.bytesDownloaded = bytesDownloaded;
            downloadInfo.avgSpeed = avgSpeedMBps;
            downloadInfo.peakSpeed = peakSpeed;
            downloadInfo.eta = eta;
            downloadInfo.progress = percentage;
            
            if (percentage !== lastPercentage && percentage % 10 === 0) {
              lastPercentage = percentage;
              lastUpdateTime = currentTime;
              lastBytesForSpeed = bytesDownloaded;
            }
          } else {
            if (bytesDownloaded % (512 * 1024) === 0) {
              const currentTime = Date.now();
              const timeDiff = (currentTime - startTime) / 1000;
              const speedMBps = timeDiff > 0 ? Math.round((bytesDownloaded / 1024 / 1024) / timeDiff * 100) / 100 : 0;
              
              downloadInfo.bytesDownloaded = bytesDownloaded;
              downloadInfo.avgSpeed = speedMBps;
              downloadInfo.peakSpeed = Math.max(downloadInfo.peakSpeed, speedMBps);
            }
          }
        });

        response.pipe(file);
        response.on('end', () => {
          if (!downloadCompleted) {
            downloadCompleted = true;
            file.close();
            
            this.activeDownloads.delete(downloadId);
            const fileHash = this.generateFileHash(metadata);
            this.trackFile(outputFileName, fileHash);
            
            resolve({
              success: true,
              outputPath: outputPath,
              fileName: outputFileName,
              metadata: metadata,
              fromCache: false,
              format: 'webm'
            });
          }
        });

        response.on('error', (err) => {
          if (!downloadCompleted) {
            downloadCompleted = true;
            this.activeDownloads.delete(downloadId);
            reject({
              success: false,
              error: `Response stream error: ${err.message}`,
              metadata: metadata
            });
          }
        });
      });

      file.on('finish', () => {
        if (!downloadCompleted) {
          downloadCompleted = true;
          
          const fileHash = this.generateFileHash(metadata);
          this.trackFile(outputFileName, fileHash);
          
          resolve({
            success: true,
            outputPath: outputPath,
            fileName: outputFileName,
            metadata: metadata,
            fromCache: false,
            format: 'webm' // Original format, no conversion
          });
        }
      });

      file.on('error', (err) => {
        if (!downloadCompleted) {
          downloadCompleted = true;
          reject({
            success: false,
            error: `Direct stream file failed: ${err.message}`,
            metadata: metadata
          });
        }
      });

      request.on('error', (err) => {
        if (!downloadCompleted) {
          downloadCompleted = true;
          reject({
            success: false,
            error: `Direct stream download failed: ${err.message}`,
            metadata: metadata
          });
        }
      });

      let lastBytesDownloaded = 0;
      let timeoutCount = 0;
      const maxTimeouts = 3;
      
      const checkTimeout = () => {
        if (!downloadCompleted) {
          timeoutCount++;
          
          if (fs.existsSync(outputPath)) {
            const stats = fs.statSync(outputPath);
            
            if (bytesDownloaded > lastBytesDownloaded) {
              lastBytesDownloaded = bytesDownloaded;
              
              if (timeoutCount < maxTimeouts) {
                setTimeout(checkTimeout, 60000);
                return;
              }
            }
            
            if (stats.size > 0) {
              const expectedSize = contentLength || 0;
              const sizeDifference = Math.abs(stats.size - expectedSize);
              const tolerance = expectedSize * 0.05;
              
              if (expectedSize === 0 || sizeDifference <= tolerance) {
                downloadCompleted = true;
                
                const fileHash = this.generateFileHash(metadata);
                this.trackFile(outputFileName, fileHash);
                
                resolve({
                  success: true,
                  outputPath: outputPath,
                  fileName: outputFileName,
                  metadata: metadata,
                  fromCache: false,
                  format: 'webm'
                });
                return;
              }
            }
          }
          
          if (timeoutCount >= maxTimeouts) {
            downloadCompleted = true;
            reject({
              success: false,
              error: `Download timeout after ${maxTimeouts} attempts`,
              metadata: metadata
            });
          } else {
            setTimeout(checkTimeout, 60000);
          }
        }
      };
      
      const timeout = setTimeout(checkTimeout, 60000);
      const originalResolve = resolve;
      const originalReject = reject;
      
      resolve = (result) => {
        clearTimeout(timeout);
        originalResolve(result);
      };
      
      reject = (error) => {
        clearTimeout(timeout);
        originalReject(error);
      };
    });
  }



  async convertToMp4(audioUrl, metadata = {}) {
    console.log('⚠️ convertToMp4 is deprecated, using convertToMp3 instead');
    return this.convertToMp3(audioUrl, metadata);
  }

  async convertWithStaticImage(audioUrl, imageUrl, metadata = {}) {
    console.log('⚠️ convertWithStaticImage is deprecated, using download method instead (ignoring image)');
    return this.convertToMp3(audioUrl, metadata);
  }

  async getFileInfo(filePath) {
    try {
      const stats = fs.statSync(filePath);
      return {
        format: {
          filename: filePath,
          size: stats.size,
          duration: 'unknown',
          bit_rate: 'unknown'
        }
      };
    } catch (err) {
      throw new Error(`Failed to get file info: ${err.message}`);
    }
  }

  deleteFile(filePath) {
    try {
      if (fs.existsSync(filePath)) {
        const fileName = path.basename(filePath);
        fs.unlinkSync(filePath);
        this.untrackFile(fileName);
        console.log('File deleted:', filePath);
        return true;
      }
      return false;
    } catch (error) {
      console.error('Error deleting file:', error);
      return false;
    }
  }

  cleanup() {
    try {
      const now = Date.now();
      const maxAge = 30 * 60 * 1000;
      let deletedCount = 0;

      Object.keys(this.fileTracker).forEach(fileName => {
        const fileInfo = this.fileTracker[fileName];
        const filePath = path.join(this.outputDir, fileName);
        
        
        if (fs.existsSync(filePath) && (now - fileInfo.createdAt) > maxAge) {
          this.deleteFile(filePath);
          deletedCount++;
        } else if (!fs.existsSync(filePath)) {
          this.untrackFile(fileName);
        }
      });

      
      const files = fs.readdirSync(this.outputDir);
      files.forEach(file => {
        if (!this.fileTracker[file]) {
          const filePath = path.join(this.outputDir, file);
          const stats = fs.statSync(filePath);
          
          if (now - stats.mtime.getTime() > maxAge) {
            this.deleteFile(filePath);
            deletedCount++;
          }
        }
      });
      
      if (deletedCount > 0) {
        console.log(`🧹 Cleanup completed: ${deletedCount} files deleted (older than 30 minutes)`);
      }
    } catch (error) {
      console.error('Cleanup error:', error);
    }
  }
}

module.exports = FFmpegConverter;
