module.exports = {
  lavalink: {
    host: 'lavahatry4.techbyte.host',
    port: 3000,
    password: 'NAIGLAVA-dash.techbyte.host',
    secure: false
  },
  server: {
    port: process.env.PORT || 3000
  },
  music: {
    deezer: {
      apiUrl: 'https://api.deezer.com'
    },
    apple: {
      apiUrl: 'https://api.music.apple.com'
    }
  },
  defaultSource: 'ytsearch'
};
