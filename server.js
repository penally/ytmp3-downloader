const express = require('express');
const cors = require('cors');
const path = require('path');
const fs = require('fs');
const config = require('./config');
const LavalinkClient = require('./lavalink-client');
const MusicSearch = require('./music-search');
const FFmpegConverter = require('./ytmp3-converter');

class MusicConverterServer {
  constructor() {
    this.app = express();
    this.port = config.server.port;
    this.lavalinkClient = new LavalinkClient();
    this.musicSearch = new MusicSearch();
    this.ffmpegConverter = new FFmpegConverter();
    
    this.setupMiddleware();
    this.setupRoutes();
    this.setupCleanup();
  }

  setupMiddleware() {
    this.app.use(cors());
    this.app.use(express.json());
    this.app.use(express.static('public'));
    
    this.app.use('/downloads', express.static('output'));
  }

  setupRoutes() {
    this.app.get('/health', (req, res) => {
      res.json({ 
        status: 'healthy', 
        timestamp: new Date().toISOString(),
        lavalink: this.lavalinkClient.isConnected()
      });
    });

    this.app.get('/downloading', (req, res) => {
      const downloads = this.ffmpegConverter.getActiveDownloads();
      res.json({
        success: true,
        downloads: downloads,
        totalDownloads: downloads.length,
        timestamp: new Date().toISOString()
      });
    });

    this.app.get('/api/music/', async (req, res) => {
      try {
        const { songtitle, artist, yearofsong, source = config.defaultSource, withImage = 'false' } = req.query;

        if (!songtitle) {
          return res.status(400).json({
            success: false,
            error: 'songtitle parameter is required'
          });
        }

        console.log(`🎵 Processing request: ${songtitle} by ${artist || 'Unknown'} (${yearofsong || 'Unknown Year'})`);

        const musicInfo = await this.musicSearch.searchMusic(songtitle, artist, yearofsong, source);
        
        if (!musicInfo) {
          return res.status(404).json({
            success: false,
            error: 'No music found for the given parameters'
          });
        }

        let trackUri = null;
        let trackInfo = null;
        const searchQuery = this.musicSearch.buildSearchQuery(songtitle, artist, yearofsong);
        const track = await this.lavalinkClient.searchTrack(searchQuery, source);
        
        if (track) {
          trackInfo = await this.lavalinkClient.getTrackInfo(track);
          trackUri = await this.lavalinkClient.getTrackUri(track);
          let originalYouTubeUrl = null;
          if (track.sourceName === 'YouTube' || track.uri?.includes('youtube.com') || track.uri?.includes('youtu.be')) {
            originalYouTubeUrl = track.uri;
            console.log(`🎵 Original YouTube URL: ${originalYouTubeUrl}`);
          }
          
          if (!trackUri && (track.sourceName === 'YouTube' || track.uri?.includes('youtube.com') || track.uri?.includes('youtu.be'))) {
            console.log('⚠️ Could not get stream URL for YouTube track, falling back to preview');
            if (musicInfo.preview) {
              trackUri = musicInfo.preview;
              trackInfo = {
                title: musicInfo.title,
                author: musicInfo.artist,
                duration: musicInfo.duration,
                url: musicInfo.preview,
                identifier: musicInfo.link.split('/').pop(),
                isStream: true,
                isSeekable: false,
                artworkUrl: musicInfo.cover
              };
            }
          } else if (trackUri) {
            console.log('✅ Using full track stream URL from Lavalink/yt-dlp');
            console.log(`🎵 Stream URL: ${trackUri}`);
          }
          
          if (originalYouTubeUrl) {
            trackInfo.originalYouTubeUrl = originalYouTubeUrl;
          }
        } else if (musicInfo.preview) {
          console.log('⚠️ Using Deezer preview URL (30 seconds only)');
          trackUri = musicInfo.preview;
          trackInfo = {
            title: musicInfo.title,
            author: musicInfo.artist,
            duration: musicInfo.duration,
            url: musicInfo.preview,
            identifier: musicInfo.link.split('/').pop(),
            isStream: true,
            isSeekable: false,
            artworkUrl: musicInfo.cover
          };
        }
        
        if (!trackUri) {
          return res.status(404).json({
            success: false,
            error: 'No valid audio source found for conversion'
          });
        }
        
        let conversionResult;
        const metadata = {
          title: musicInfo.title,
          artist: musicInfo.artist,
          album: musicInfo.album
        };
        
        if (trackInfo && trackInfo.originalYouTubeUrl) {
          metadata.originalYouTubeUrl = trackInfo.originalYouTubeUrl;
        }
        
        if (withImage === 'true' && musicInfo.cover) {
          conversionResult = await this.ffmpegConverter.convertWithStaticImage(
            trackUri,
            musicInfo.cover,
            metadata
          );
        } else {
          conversionResult = await this.ffmpegConverter.convertToMp4(
            trackUri,
            metadata
          );
        }

        if (conversionResult.success) {
          const baseUrl = `${req.protocol}://${req.get('host')}`;
          
          if (conversionResult.fromCache) {
            console.log(`🎯 Serving from cache: ${musicInfo.title} by ${musicInfo.artist}`);
          }
          
          res.json({
            success: true,
            data: {
              downloadUrl: `${baseUrl}/downloads/${conversionResult.fileName}`,
              fileName: conversionResult.fileName,
              fromCache: conversionResult.fromCache || false,
              metadata: {
                title: musicInfo.title,
                artist: musicInfo.artist,
                album: musicInfo.album,
                duration: musicInfo.duration,
                source: musicInfo.source
              },
              trackInfo: trackInfo
            }
          });
        } else {
          res.status(500).json({
            success: false,
            error: 'Conversion failed',
            details: conversionResult.error
          });
        }

      } catch (error) {
        console.error('API Error:', error);
        res.status(500).json({
          success: false,
          error: 'Internal server error',
          details: error.message
        });
      }
    });

    this.app.get('/api/music/search', async (req, res) => {
      try {
        const { songtitle, artist, yearofsong, source = config.defaultSource } = req.query;

        if (!songtitle) {
          return res.status(400).json({
            success: false,
            error: 'songtitle parameter is required'
          });
        }

        const musicInfo = await this.musicSearch.searchMusic(songtitle, artist, yearofsong, source);
        
        if (!musicInfo) {
          return res.status(404).json({
            success: false,
            error: 'No music found for the given parameters'
          });
        }

        const baseUrl = `${req.protocol}://${req.get('host')}`;
        const musicUrl = new URL('/api/music/', baseUrl);
        musicUrl.searchParams.set('songtitle', songtitle);
        if (artist) musicUrl.searchParams.set('artist', artist);
        if (yearofsong) musicUrl.searchParams.set('yearofsong', yearofsong);
        if (source && source !== 'deezer') musicUrl.searchParams.set('source', source);

        res.json({
          success: true,
          data: musicInfo,
          convertUrl: musicUrl.toString()
        });

      } catch (error) {
        console.error('Search Error:', error);
        res.status(500).json({
          success: false,
          error: 'Internal server error',
          details: error.message
        });
      }
    });

    this.app.get('/api/music/info/:filename', async (req, res) => {
      try {
        const { filename } = req.params;
        const filePath = path.join(__dirname, 'output', filename);

        if (!fs.existsSync(filePath)) {
          return res.status(404).json({
            success: false,
            error: 'File not found'
          });
        }

        const fileInfo = await this.ffmpegConverter.getFileInfo(filePath);
        const stats = fs.statSync(filePath);

        res.json({
          success: true,
          data: {
            filename: filename,
            size: stats.size,
            created: stats.birthtime,
            modified: stats.mtime,
            metadata: fileInfo
          }
        });

      } catch (error) {
        console.error('File Info Error:', error);
        res.status(500).json({
          success: false,
          error: 'Internal server error',
          details: error.message
        });
      }
    });

    this.app.delete('/api/music/delete/:filename', (req, res) => {
      try {
        const { filename } = req.params;
        const filePath = path.join(__dirname, 'output', filename);

        if (!fs.existsSync(filePath)) {
          return res.status(404).json({
            success: false,
            error: 'File not found'
          });
        }

        const deleted = this.ffmpegConverter.deleteFile(filePath);
        
        res.json({
          success: deleted,
          message: deleted ? 'File deleted successfully' : 'Failed to delete file'
        });

      } catch (error) {
        console.error('Delete Error:', error);
        res.status(500).json({
          success: false,
          error: 'Internal server error',
          details: error.message
        });
      }
    });

    this.app.post('/api/music/cleanup', (req, res) => {
      try {
        this.ffmpegConverter.cleanup();
        res.json({
          success: true,
          message: 'Cleanup process initiated'
        });
      } catch (error) {
        console.error('Cleanup Error:', error);
        res.status(500).json({
          success: false,
          error: 'Internal server error',
          details: error.message
        });
      }
    });

    this.app.get('/api/music/storage', (req, res) => {
      try {
        const files = fs.readdirSync(path.join(__dirname, 'output'));
        const now = Date.now();
        const maxAge = 30 * 60 * 1000;
        
        let totalSize = 0;
        let filesToDelete = 0;
        const fileList = [];

        files.forEach(file => {
          const filePath = path.join(__dirname, 'output', file);
          const stats = fs.statSync(filePath);
          const age = now - stats.mtime.getTime();
          const isExpired = age > maxAge;
          
          totalSize += stats.size;
          if (isExpired) filesToDelete++;
          
          fileList.push({
            name: file,
            size: stats.size,
            created: stats.birthtime,
            modified: stats.mtime,
            ageMinutes: Math.round(age / (60 * 1000)),
            isExpired: isExpired
          });
        });

        res.json({
          success: true,
          data: {
            totalFiles: files.length,
            totalSizeBytes: totalSize,
            totalSizeMB: Math.round(totalSize / (1024 * 1024) * 100) / 100,
            filesToDelete: filesToDelete,
            cleanupIntervalMinutes: 30,
            cacheEnabled: true,
            files: fileList
          }
        });

      } catch (error) {
        console.error('Storage Status Error:', error);
        res.status(500).json({
          success: false,
          error: 'Internal server error',
          details: error.message
        });
      }
    });

    this.app.get('/api/docs', (req, res) => {
      res.json({
        title: 'Lavalink to MP4 Converter API',
        version: '1.0.0',
        endpoints: {
          'GET /api/music/': {
            description: 'Convert music to MP4',
            parameters: {
              songtitle: 'Required. Song title to search for',
              artist: 'Optional. Artist name',
              yearofsong: 'Optional. Year of the song',
              source: `Optional. Music source (spotify, deezer, apple). Default: ${config.defaultSource}`,
              withImage: 'Optional. Include album cover (true/false). Default: false'
            },
            example: '/api/music/?songtitle=Bohemian Rhapsody&artist=Queen&yearofsong=1975'
          },
          'GET /api/music/search': {
            description: 'Search for music without conversion',
            parameters: {
              songtitle: 'Required. Song title to search for',
              artist: 'Optional. Artist name',
              yearofsong: 'Optional. Year of the song',
              source: `Optional. Music source (spotify, deezer, apple). Default: ${config.defaultSource}`
            }
          },
          'GET /api/music/info/:filename': {
            description: 'Get information about a converted file'
          },
          'DELETE /api/music/delete/:filename': {
            description: 'Delete a converted file'
          },
          'POST /api/music/cleanup': {
            description: 'Manually trigger cleanup of old files (older than 30 minutes)'
          },
          'GET /api/music/storage': {
            description: 'Get storage status and file information'
          }
        }
      });
    });
  }

  setupCleanup() {
    setInterval(() => {
      this.ffmpegConverter.cleanup();
    }, 10 * 60 * 1000);
    
    this.ffmpegConverter.cleanup();
  }

  async start() {
    try {
      const connected = await this.lavalinkClient.connect();
      if (!connected) {
        console.error('❌ Failed to connect to Lavalink. Server will start but conversion may not work.');
      }

      this.app.listen(this.port, () => {
        console.log(`🚀 Server running on http://localhost:${this.port}`);
        console.log(`📚 API Documentation: http://localhost:${this.port}/api/docs`);
        console.log(`🎵 Music Converter: http://localhost:${this.port}/api/music/`);
        console.log(`🔍 Music Search: http://localhost:${this.port}/api/music/search`);
      });

    } catch (error) {
      console.error('❌ Failed to start server:', error);
      process.exit(1);
    }
  }

  async stop() {
    console.log('🛑 Stopping server...');
    this.lavalinkClient.disconnect();
    process.exit(0);
  }
}

process.on('SIGINT', async () => {
  console.log('\n🛑 Received SIGINT. Gracefully shutting down...');
  if (global.server) {
    await global.server.stop();
  }
});

process.on('SIGTERM', async () => {
  console.log('\n🛑 Received SIGTERM. Gracefully shutting down...');
  if (global.server) {
    await global.server.stop();
  }
});

const server = new MusicConverterServer();
global.server = server;
server.start();
