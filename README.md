# Lavalink Audio Downloader

A Node.js API that downloads and converts music from Lavalink audio streams to MP3 format using external conversion services (ezconv.com), with support for Deezer and Apple Music search.

## Features

- 🎵 Download and convert Lavalink audio streams to MP3
- 🔍 Search music using Deezer and Apple Music APIs
- 🌐 Uses external conversion service (ezconv.com) for reliable conversion
- 📱 RESTful API endpoints
- 🧹 Automatic file cleanup (30-minute retention)
- ⚡ Fast conversion without local FFmpeg dependency
- 💾 File caching to avoid duplicate conversions
- 📊 Download progress tracking

## Prerequisites

- Node.js (v14 or higher)
- Internet connection for external conversion service
- Lavalink server access

## Installation

1. Clone or download this project
2. Install dependencies:
```bash
npm install
```

**Note**: No FFmpeg installation required! This project uses external conversion services.

## Configuration

The server is configured to connect to:
- **Host**: lavahatry4.techbyte.host
- **Port**: 3000
- **Password**: NAIGLAVA-dash.techbyte.host
- **Secure**: false

You can modify these settings in `config.js`.

## Usage

### Start the Server

```bash
npm start
```

The server will start on `http://localhost:3000`

### API Endpoints

#### 1. Convert Music to MP3
```
GET /api/music/?songtitle=SONG_TITLE&artist=ARTIST&yearofsong=YEAR
```

**Parameters:**
- `songtitle` (required): Song title to search for
- `artist` (optional): Artist name
- `yearofsong` (optional): Year of the song
- `source` (optional): Music source (`ytsearch`, `deezer`, or `apple`). Default: `ytsearch`
- `withImage` (optional): Include album cover (`true` or `false`). Default: `false`

**Example:**
```
GET /api/music/?songtitle=Bohemian Rhapsody&artist=Queen&yearofsong=1975
```

**Response:**
```json
{
  "success": true,
  "data": {
    "downloadUrl": "/downloads/abc123.mp3",
    "fileName": "abc123.mp3",
    "fromCache": false,
    "metadata": {
      "title": "Bohemian Rhapsody",
      "artist": "Queen",
      "album": "A Night at the Opera",
      "duration": 355,
      "source": "deezer"
    },
    "trackInfo": {
      "title": "Bohemian Rhapsody",
      "author": "Queen",
      "duration": 355000,
      "url": "https://...",
      "identifier": "...",
      "isStream": true,
      "isSeekable": false,
      "artworkUrl": "https://..."
    }
  }
}
```

#### 2. Search Music (without conversion)
```
GET /api/music/search?songtitle=SONG_TITLE&artist=ARTIST&yearofsong=YEAR
```

#### 3. Get File Information
```
GET /api/music/info/FILENAME
```

#### 4. Delete File
```
DELETE /api/music/delete/FILENAME
```

#### 5. Manual Cleanup
```
POST /api/music/cleanup
```

#### 6. Storage Status
```
GET /api/music/storage
```

#### 7. Active Downloads
```
GET /downloading
```

#### 8. API Documentation
```
GET /api/docs
```

#### 9. Health Check
```
GET /health
```

## Examples

### Basic Conversion
```bash
curl "http://localhost:3000/api/music/?songtitle=Imagine&artist=John Lennon"
```

### With Album Cover (Note: Currently ignored, downloads MP3 only)
```bash
curl "http://localhost:3000/api/music/?songtitle=Hotel California&artist=Eagles&withImage=true"
```

### Search Only
```bash
curl "http://localhost:3000/api/music/search?songtitle=Stairway to Heaven&artist=Led Zeppelin"
```

### Check Active Downloads
```bash
curl "http://localhost:3000/downloading"
```

### Check Storage Status
```bash
curl "http://localhost:3000/api/music/storage"
```

## File Management

- Converted files are stored in the `output/` directory
- Files are automatically cleaned up after 30 minutes
- You can manually delete files using the DELETE endpoint
- Download files using the provided download URL
- Files are cached to avoid duplicate conversions
- Supports both MP3 and WebM formats depending on source

## Error Handling

The API returns appropriate HTTP status codes:
- `200`: Success
- `400`: Bad Request (missing required parameters)
- `404`: Not Found (music not found)
- `500`: Internal Server Error

## Development

For development with auto-restart:
```bash
npm run dev
```

## Troubleshooting

1. **Conversion service unavailable**: The service uses ezconv.com for conversion. Check your internet connection and try again
2. **Lavalink connection failed**: Check your internet connection and Lavalink server status
3. **Music not found**: Try different search terms or check if the music exists in the source
4. **Download timeout**: Large files may take time to convert. Check the `/downloading` endpoint for progress
5. **Memory issues**: The service automatically manages memory and uses lightweight conversion settings

## License

MIT License
