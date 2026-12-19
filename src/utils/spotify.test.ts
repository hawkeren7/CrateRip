import test from 'node:test';
import assert from 'node:assert/strict';
import {
  parseSpotifyUrl,
  validateSpotifyCdnUrl,
  validateTrustedPreviewAudioUrl,
  stripControlChars,
  extractPlaylistFromEmbedHtml,
  formatDuration,
  formatTotalDuration,
} from './spotify.ts';
import {
  sanitizeFilename,
  buildContentDispositionHeader,
  buildTrackOutputFilename,
  buildFfmpegArgs,
  parseFfprobeSummary,
  formatBytes,
  getNextQueueIndex,
  getPrevQueueIndex,
  extractYouTubeMusicCandidates,
  pickBestFullTrackCandidate,
} from './audio.ts';
import {
  buildRecommendationQueries,
  dedupeAndFilterRecommendations,
  normalizeRecentSearches,
  roundRobinMergeTracks,
} from './recommendations.ts';
import type { TrackItem } from '../types/playlist.ts';

test('parseSpotifyUrl parses playlist, album, track, intl paths, and URIs', () => {
  const pl = parseSpotifyUrl(
    'https://open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M?si=abc123',
  );
  assert.equal(pl.type, 'playlist');
  assert.equal(pl.id, '37i9dQZF1DXcBWIGoYBM5M');
  assert.equal(
    pl.embedUrl,
    'https://open.spotify.com/embed/playlist/37i9dQZF1DXcBWIGoYBM5M',
  );

  const intl = parseSpotifyUrl(
    'https://open.spotify.com/intl-de/album/4aawyAB9vmqN3uQ7FjRGTy',
  );
  assert.equal(intl.type, 'album');
  assert.equal(intl.id, '4aawyAB9vmqN3uQ7FjRGTy');

  const uri = parseSpotifyUrl('spotify:track:0KZi2EIPlUGzm75Mcp9MGo');
  assert.equal(uri.type, 'track');
  assert.equal(uri.id, '0KZi2EIPlUGzm75Mcp9MGo');
});

test('parseSpotifyUrl rejects non-Spotify hosts, userinfo spoofing, and malformed URLs', () => {
  assert.throws(() => parseSpotifyUrl(''));
  assert.throws(() => parseSpotifyUrl('http://127.0.0.1:3000/playlist/37i9dQZF1DXcBWIGoYBM5M'));
  assert.throws(() => parseSpotifyUrl('https://evil.com/playlist/37i9dQZF1DXcBWIGoYBM5M'));
  assert.throws(() => parseSpotifyUrl('https://user:pass@open.spotify.com/playlist/37i9dQZF1DXcBWIGoYBM5M'));
  assert.throws(() => parseSpotifyUrl('https://open.spotify.com/playlist/short'));
  assert.throws(() => parseSpotifyUrl('javascript:alert(1)'));
});

test('CDN and preview audio validators block SSRF and non-HTTPS schemes', () => {
  assert.equal(
    validateSpotifyCdnUrl('https://i.scdn.co/image/ab67706f0000000221a4937872f1dc81e2f37cd1'),
    'https://i.scdn.co/image/ab67706f0000000221a4937872f1dc81e2f37cd1',
  );
  assert.equal(
    validateTrustedPreviewAudioUrl('https://p.scdn.co/mp3-preview/eff61df0d200aef2f7e1bf644ab256df4b51d117'),
    'https://p.scdn.co/mp3-preview/eff61df0d200aef2f7e1bf644ab256df4b51d117',
  );
  assert.equal(
    validateTrustedPreviewAudioUrl('https://audio-ssl.itunes.apple.com/itunes-assets/sample.m4a'),
    'https://audio-ssl.itunes.apple.com/itunes-assets/sample.m4a',
  );
  assert.equal(validateTrustedPreviewAudioUrl('https://user@p.scdn.co/mp3-preview/x'), null);
  assert.equal(validateTrustedPreviewAudioUrl('https://p.scdn.co:8443/mp3-preview/x'), null);
  assert.equal(validateSpotifyCdnUrl('http://i.scdn.co/image/abc'), null);
  assert.equal(validateSpotifyCdnUrl('https://169.254.169.254/latest/meta-data'), null);
});

test('buildContentDispositionHeader safely handles non-ASCII and blocks CRLF injection', () => {
  const header = buildContentDispositionHeader("Today’s Top Hits\r\nX-Injected: evil.zip");
  assert.ok(!header.includes('\r'));
  assert.ok(!header.includes('\n'));
  assert.ok(header.includes("filename*=UTF-8''"));
  // Verify every character in header is valid ASCII printable for Node HTTP headers
  assert.ok(/^[\x20-\x7E]+$/.test(header));
  assert.equal(stripControlChars('Song\r\n#EXTINF:0,bad'), 'Song #EXTINF:0,bad');
});

test('extractPlaylistFromEmbedHtml extracts playlist metadata and tracks', () => {
  const sampleHtml = `
    <html><body>
      <script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
        props: {
          pageProps: {
            state: {
              data: {
                entity: {
                  title: 'Studio Test Mix',
                  subtitle: 'Crate Curator',
                  coverArt: {
                    sources: [{ url: 'https://i.scdn.co/image/cover123' }],
                  },
                  trackList: [
                    {
                      uri: 'spotify:track:0KZi2EIPlUGzm75Mcp9MGo',
                      title: 'First Track',
                      subtitle: 'Artist\u00a0One, Artist Two',
                      isExplicit: true,
                      duration: 185000,
                      audioPreview: {
                        url: 'https://p.scdn.co/mp3-preview/sample1',
                      },
                    },
                  ],
                },
              },
            },
          },
        },
      })}</script>
    </body></html>
  `;

  const parsed = extractPlaylistFromEmbedHtml(
    sampleHtml,
    'playlist',
    '37i9dQZF1DXcBWIGoYBM5M',
  );
  assert.equal(parsed.title, 'Studio Test Mix');
  assert.equal(parsed.subtitle, 'Crate Curator');
  assert.equal(parsed.tracks.length, 1);
  assert.equal(parsed.tracks[0].artist, 'Artist One, Artist Two');
  assert.equal(parsed.tracks[0].explicit, true);
  assert.equal(parsed.totalDurationMs, 185000);
});

test('sanitizeFilename and buildTrackOutputFilename strip traversal and unsafe chars', () => {
  assert.equal(sanitizeFilename('../../etc/passwd'), 'etc-passwd');
  assert.equal(sanitizeFilename('AC/DC: Back*In?Black'), 'AC-DC- Back-In-Black');
  assert.equal(
    buildTrackOutputFilename(3, 'Daft Punk', 'Around / The World', 'mp3'),
    '03 - Daft Punk - Around - The World.mp3',
  );
});

test('buildFfmpegArgs generates valid codec flags and metadata tags', () => {
  const mp3Args = buildFfmpegArgs({
    inputPath: '/tmp/in.mp3',
    coverPath: '/tmp/cover.jpg',
    outputPath: '/tmp/out.mp3',
    formatId: 'mp3_320',
    metadata: {
      title: 'Midnight City',
      artist: 'M83',
      album: 'Hurry Up',
      trackNumber: 2,
    },
  });
  assert.ok(mp3Args.includes('libmp3lame'));
  assert.ok(mp3Args.includes('320k'));
  assert.ok(mp3Args.includes('attached_pic'));
  assert.ok(mp3Args.includes('title=Midnight City'));

  const opusArgs = buildFfmpegArgs({
    inputPath: '/tmp/in.mp3',
    coverPath: '/tmp/cover.jpg',
    outputPath: '/tmp/out.opus',
    formatId: 'opus_192',
    metadata: {
      title: 'Intro',
      artist: 'M83',
      album: 'Hurry Up',
      trackNumber: 1,
    },
  });
  assert.ok(opusArgs.includes('libopus'));
  assert.ok(opusArgs.includes('-vn'));
});

test('queue navigation handles repeat off, repeat all, repeat one, and shuffle', () => {
  assert.equal(
    getNextQueueIndex({ currentIndex: 2, queueLength: 3, repeatMode: 'off', shuffle: false }),
    null,
  );
  assert.equal(
    getNextQueueIndex({ currentIndex: 2, queueLength: 3, repeatMode: 'all', shuffle: false }),
    0,
  );
  assert.equal(
    getNextQueueIndex({ currentIndex: 1, queueLength: 3, repeatMode: 'one', shuffle: false }),
    1,
  );
  const shuffled = getNextQueueIndex({
    currentIndex: 0,
    queueLength: 4,
    repeatMode: 'off',
    shuffle: true,
    randomValue: 0.5,
  });
  assert.notEqual(shuffled, 0);
  assert.equal(
    getPrevQueueIndex({ currentIndex: 0, queueLength: 4, repeatMode: 'all' }),
    3,
  );
});

test('parseFfprobeSummary and formatting helpers produce crisp values', () => {
  const summary = parseFfprobeSummary(
    JSON.stringify({
      format: { duration: '29.7', bit_rate: '321000', size: '1192000' },
      streams: [
        {
          codec_type: 'audio',
          codec_name: 'mp3',
          sample_rate: '44100',
          channels: 2,
          bit_rate: '320000',
        },
      ],
    }),
    1192000,
  );
  assert.equal(summary.codec, 'MP3');
  assert.equal(summary.bitrateKbps, 320);
  assert.equal(summary.sampleRateHz, 44100);
  assert.equal(summary.channels, 2);
  assert.equal(formatDuration(187906), '3:07');
  assert.equal(formatTotalDuration(5400000), '1 hr 30 min');
  assert.equal(formatBytes(1572864), '1.50 MB');
});

test('extractYouTubeMusicCandidates and pickBestFullTrackCandidate prefer clean official tracks', () => {
  const sample = {
    contents: [
      {
        musicResponsiveListItemRenderer: {
          playlistItemData: { videoId: 'AbCdEf12345' },
          flexColumns: [
            {
              musicResponsiveListItemFlexColumnRenderer: {
                text: { runs: [{ text: 'Blinding Lights (Nightcore)' }] },
              },
            },
            {
              musicResponsiveListItemFlexColumnRenderer: {
                text: { runs: [{ text: 'NightcoreBot • 2:10' }] },
              },
            },
          ],
        },
      },
      {
        musicResponsiveListItemRenderer: {
          playlistItemData: { videoId: 'J7p4bzqLvCw' },
          flexColumns: [
            {
              musicResponsiveListItemFlexColumnRenderer: {
                text: { runs: [{ text: 'Blinding Lights' }] },
              },
            },
            {
              musicResponsiveListItemFlexColumnRenderer: {
                text: { runs: [{ text: 'The Weeknd • After Hours • 3:22' }] },
              },
            },
          ],
        },
      },
    ],
  };

  const candidates = extractYouTubeMusicCandidates(sample);
  assert.equal(candidates.length, 2);
  assert.equal(candidates[1].durationSec, 202);

  const picked = pickBestFullTrackCandidate(
    candidates,
    'The Weeknd',
    'Blinding Lights',
    200000,
  );
  assert.equal(picked?.videoId, 'J7p4bzqLvCw');
  assert.equal(
    validateTrustedPreviewAudioUrl('https://aac.saavncdn.com/123/song_320.mp4'),
    'https://aac.saavncdn.com/123/song_320.mp4',
  );
});

test('buildRecommendationQueries personalizes from liked/recent artists and custom seeds', () => {
  const sampleTrack: TrackItem = {
    id: 'it_100',
    uri: 'itunes:track:100',
    trackNumber: 1,
    title: 'After Hours',
    artist: 'The Weeknd, Metro Boomin',
    album: 'After Hours',
    durationMs: 360000,
    explicit: true,
    coverArtUrl: null,
    audioPreviewUrl: null,
  };

  const fromLiked = buildRecommendationQueries({
    moodId: 'for_you',
    likedTracks: [sampleTrack],
    recentTracks: [],
  });
  assert.deepEqual(fromLiked.queries, ['The Weeknd']);
  assert.ok(fromLiked.basisLabel.includes('The Weeknd'));

  const fromSeed = buildRecommendationQueries({
    moodId: 'chill',
    likedTracks: [],
    recentTracks: [],
    seedQuery: 'Daft Punk',
  });
  assert.deepEqual(fromSeed.queries, ['Daft Punk', 'Daft Punk mix']);
  assert.ok(fromSeed.basisLabel.includes('Daft Punk'));

  const fromTrack = buildRecommendationQueries({
    moodId: 'trending',
    likedTracks: [],
    recentTracks: [],
    seedTrack: sampleTrack,
  });
  assert.equal(fromTrack.queries[0], 'The Weeknd');
  assert.ok(fromTrack.basisLabel.includes('After Hours'));
});

test('roundRobinMergeTracks, dedupeAndFilterRecommendations, and normalizeRecentSearches work cleanly', () => {
  const mk = (id: string, title: string, artist: string): TrackItem => ({
    id,
    uri: `itunes:track:${id}`,
    trackNumber: 1,
    title,
    artist,
    album: 'Album',
    durationMs: 200000,
    explicit: false,
    coverArtUrl: null,
    audioPreviewUrl: null,
  });

  const merged = roundRobinMergeTracks([
    [mk('1', 'Song A', 'Artist 1'), mk('2', 'Song A (Live)', 'Artist 1')],
    [mk('3', 'Song B', 'Artist 2'), mk('4', 'Song C', 'Artist 3')],
  ]);
  assert.deepEqual(merged.map((t) => t.id), ['1', '3', '2', '4']);

  const deduped = dedupeAndFilterRecommendations(
    merged,
    new Set(['3']),
    new Set(),
    10,
  );
  // '3' excluded by ID; '2' deduped against '1' by normalized title+artist
  assert.deepEqual(deduped.map((t) => t.id), ['1', '4']);
  assert.deepEqual(deduped.map((t) => t.trackNumber), [1, 2]);

  const history = normalizeRecentSearches(
    ['Coldplay', 'SZA', 'Daft Punk', 'Drake', 'Dua Lipa', 'Kendrick'],
    'sza',
    6,
  );
  assert.equal(history.length, 6);
  assert.equal(history[0], 'sza');
  assert.equal(history.filter((x) => x.toLowerCase() === 'sza').length, 1);
});

