const axios = require('axios');
const config = require('./config');

class MusicSearch {
  constructor() {
    this.deezerApiUrl = config.music.deezer.apiUrl;
    this.appleApiUrl = config.music.apple.apiUrl;
  }

  async searchDeezer(songTitle, artist, year) {
    try {
      let query = songTitle;
      if (artist) {
        query += ` artist:"${artist}"`;
      }
      if (year) {
        query += ` year:${year}`;
      }

      const response = await axios.get(`${this.deezerApiUrl}/search/track`, {
        params: {
          q: query,
          limit: 1
        }
      });

      if (response.data.data && response.data.data.length > 0) {
        const track = response.data.data[0];
        return {
          title: track.title,
          artist: track.artist.name,
          album: track.album.title,
          duration: track.duration,
          preview: track.preview,
          link: track.link,
          cover: track.album.cover_medium,
          source: 'deezer'
        };
      }
      return null;
    } catch (error) {
      console.error('Deezer search error:', error.message);
      return null;
    }
  }

  async searchAppleMusic(songTitle, artist, year) {
    try {
      let query = songTitle;
      if (artist) {
        query += ` ${artist}`;
      }
      if (year) {
        query += ` ${year}`;
      }

      return {
        title: songTitle,
        artist: artist || 'Unknown Artist',
        album: 'Unknown Album',
        duration: 180,
        preview: null,
        link: null,
        cover: null,
        source: 'apple_music',
        note: 'Apple Music API requires authentication token'
      };
    } catch (error) {
      console.error('Apple Music search error:', error.message);
      return null;
    }
  }

  async searchMusic(songTitle, artist, year, source = 'deezer') {
    if (source === 'deezer') {
      return await this.searchDeezer(songTitle, artist, year);
    } else if (source === 'apple') {
      return await this.searchAppleMusic(songTitle, artist, year);
    } else {
      const deezerResult = await this.searchDeezer(songTitle, artist, year);
      if (deezerResult) return deezerResult;
      
      return await this.searchAppleMusic(songTitle, artist, year);
    }
  }

  buildSearchQuery(songTitle, artist, year) {
    let query = songTitle;
    if (artist) {
      query += ` ${artist}`;
    }
    if (year) {
      query += ` ${year}`;
    }
    return query;
  }
}

module.exports = MusicSearch;
