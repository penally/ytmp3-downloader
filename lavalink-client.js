const { Manager } = require('magmastream');
const config = require('./config');
const ytdl = require('@distube/ytdl-core');

class LavalinkClient {
  constructor() {
    this.manager = new Manager({
      nodes: [
        {
          host: config.lavalink.host,
          port: config.lavalink.port,
          password: config.lavalink.password,
          secure: config.lavalink.secure,
          identifier: 'mp4-converter-node',
          retryAmount: 5,
          retryDelay: 30000
        }
      ],
      sendPayload: (guildId, payload) => {
      },
      playNextOnEnd: false,
      send: (guildId, payload) => {
      }
    });

    this.connected = false;
    this.setupEventHandlers();
  }

  setupEventHandlers() {
    this.manager.on('nodeConnect', (node) => {
      this.connected = true;
    });

    this.manager.on('nodeError', (node, error) => {
    });

    this.manager.on('nodeDisconnect', (node) => {
      this.connected = false;
    });

    this.manager.on('nodeReady', (node, stats) => {
    });

    this.manager.on('debug', (message) => {
    });

    this.manager.on('error', (error) => {
    });
  }

  async connect() {
    try {
      this.manager.options.clientId = '1234567890123456789';
      
      this.manager.init();
      
      await new Promise(resolve => setTimeout(resolve, 3000));
      
      return true;
    } catch (error) {
      return false;
    }
  }

  async searchTrack(query, source = null) {
    try {
      const searchSource = source || config.defaultSource;
      
      const usableNode = this.manager.useableNode;
      
      if (!usableNode) {
        return null;
      }
      
      const result = await this.manager.search({
        query: query,
        source: searchSource
      }, 'mp4-converter');
      
      if (result.loadType === 'error') {
        return null;
      }
      
      if (result.loadType === 'empty') {
        const youtubeResult = await this.manager.search({
          query: query,
          source: 'ytsearch'
        }, 'mp4-converter');
        
        if (youtubeResult.tracks && youtubeResult.tracks.length > 0) {
          const firstTrack = youtubeResult.tracks[0];
          return firstTrack;
        }
        
        const directYoutubeResult = await this.manager.search({
          query: `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`,
          source: 'youtube'
        }, 'mp4-converter');
        
        if (directYoutubeResult.tracks && directYoutubeResult.tracks.length > 0) {
          const firstTrack = directYoutubeResult.tracks[0];
          return firstTrack;
        }
        
        const soundcloudResult = await this.manager.search({
          query: query,
          source: 'soundcloud'
        }, 'mp4-converter');
        
        if (soundcloudResult.tracks && soundcloudResult.tracks.length > 0) {
          const firstTrack = soundcloudResult.tracks[0];
          return firstTrack;
        }
        
        return null;
      }
      
      const firstTrack = result.tracks && result.tracks.length > 0 ? result.tracks[0] : null;
      if (firstTrack) {
        return firstTrack;
      }
      
      return null;
    } catch (error) {
      return null;
    }
  }

  async getTrackInfo(track) {
    if (!track) return null;
    
    return {
      title: track.title,
      author: track.author,
      duration: track.duration,
      url: track.url,
      identifier: track.identifier,
      isStream: track.isStream,
      isSeekable: track.isSeekable,
      artworkUrl: track.artworkUrl,
      encoded: track.encoded,
      sourceName: track.sourceName,
      isrc: track.isrc
    };
  }

  async getTrackUri(track) {
    if (!track) return null;
    
    try {
      if (track.sourceName === 'YouTube' || track.uri?.includes('youtube.com') || track.uri?.includes('youtu.be')) {
        try {
          const videoInfo = await ytdl.getInfo(track.uri, {
            requestOptions: {
              headers: {
                'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/91.0.4472.124 Safari/537.36'
              }
            }
          });
          
          const audioFormats = ytdl.filterFormats(videoInfo.formats, 'audioonly');
          
          if (audioFormats.length > 0) {
            const bestAudio = audioFormats
              .filter(format => format.hasAudio && !format.hasVideo && format.url)
              .sort((a, b) => {
                const aBitrate = parseInt(a.bitrate) || 0;
                const bBitrate = parseInt(b.bitrate) || 0;
                return bBitrate - aBitrate;
              })[0];
            
            if (bestAudio && bestAudio.url) {
              return bestAudio.url;
            }
          }
          
          const anyAudioFormats = videoInfo.formats.filter(format => format.hasAudio && format.url);
          if (anyAudioFormats.length > 0) {
            const bestFormat = anyAudioFormats
              .sort((a, b) => {
                const aBitrate = parseInt(a.bitrate) || 0;
                const bBitrate = parseInt(b.bitrate) || 0;
                return bBitrate - aBitrate;
              })[0];
            
            if (bestFormat && bestFormat.url) {
              return bestFormat.url;
            }
          }
        } catch (ytdlError) {
        }
        
        return null;
      }
      
      if (track.uri) {
        return track.uri;
      }
      
      return null;
    } catch (error) {
      return null;
    }
  }

  isConnected() {
    return this.connected;
  }

  disconnect() {
    this.connected = false;
  }
}

module.exports = LavalinkClient;

