import assert from 'node:assert/strict';
import test from 'node:test';
import { RECOMMENDED_PLAYLIST_CATALOG } from '../data/curatedPlaylists.ts';
import type { TrackItem } from '../types/playlist.ts';
import {
  buildRadioStationSubtitle,
  buildSongRadioQueries,
  dedupeAndFilterRecommendations,
  extractYouTubeMusicRadioTracks,
  getRecommendedPlaylists,
  parseDurationTextToMs,
  pickBestDeezerArtist,
  splitTrackArtists,
  trackDedupKey,
  validateRadioArtUrl,
} from './recommendations.ts';

const sampleTrack: TrackItem = {
  id: 'seed_1',
  uri: 'itunes:track:1',
  trackNumber: 1,
  title: 'Blinding Lights',
  artist: 'The Weeknd, Daft Punk',
  album: 'After Hours',
  durationMs: 200000,
  explicit: false,
  coverArtUrl: null,
  audioPreviewUrl: null,
};

test('splitTrackArtists splits collaborations cleanly without duplicates', () => {
  assert.deepEqual(
    splitTrackArtists('Arijit Singh feat. Pritam & Arijit Singh'),
    ['Arijit Singh', 'Pritam'],
  );
});

test('buildSongRadioQueries returns diverse queries and station subtitle', () => {
  const r0 = buildSongRadioQueries(sampleTrack, 0);
  const r1 = buildSongRadioQueries(sampleTrack, 1);
  assert.equal(r0.queries.length, 3);
  assert.ok(r0.stationSubtitle.includes('The Weeknd'));
  assert.notDeepEqual(r0.queries, r1.queries);
});

test('buildSongRadioQueries falls back cleanly for unknown artists', () => {
  const unknown: TrackItem = {
    ...sampleTrack,
    id: 'u1',
    title: 'Midnight Echo',
    artist: 'Unknown Indie Band',
    album: 'Single',
  };
  const r = buildSongRadioQueries(unknown, 0);
  assert.ok(r.queries.length >= 2);
  assert.ok(r.stationSubtitle.includes('Unknown Indie Band'));
});

test('getRecommendedPlaylists filters by category and personalizes for_you', () => {
  const chill = getRecommendedPlaylists({
    catalog: RECOMMENDED_PLAYLIST_CATALOG,
    category: 'chill',
    activeMoodId: 'for_you',
    likedTracks: [],
    recentTracks: [],
    recentPlaylistIds: new Set(),
    limit: 4,
  });
  assert.equal(chill.playlists.length, 4);
  assert.ok(chill.playlists.every((p) => p.moodTags.includes('chill')));

  const personal = getRecommendedPlaylists({
    catalog: RECOMMENDED_PLAYLIST_CATALOG,
    category: 'for_you',
    activeMoodId: 'rock',
    likedTracks: [
      {
        ...sampleTrack,
        artist: 'Foo Fighters',
        title: 'Everlong',
        album: 'The Colour and the Shape',
      },
    ],
    recentTracks: [],
    recentPlaylistIds: new Set(),
    limit: 4,
  });
  assert.ok(
    personal.playlists.some((p) => p.moodTags.includes('rock')),
    'Expected rock playlists to rank high for Foo Fighters fan',
  );
});

test('dedupeAndFilterRecommendations removes seed duplicates', () => {
  const items: TrackItem[] = [
    sampleTrack,
    { ...sampleTrack, id: 'dup_2', title: 'Blinding Lights (Radio Edit)' },
    { ...sampleTrack, id: 'ok_3', title: 'Starboy' },
  ];
  const out = dedupeAndFilterRecommendations(
    items,
    new Set(['seed_1']),
    new Set([trackDedupKey(sampleTrack.title, sampleTrack.artist)]),
    10,
  );
  assert.equal(out.length, 1);
  assert.equal(out[0].title, 'Starboy');
});

test('parseDurationTextToMs and validateRadioArtUrl handle valid and invalid inputs', () => {
  assert.equal(parseDurationTextToMs('4:22'), 262000);
  assert.equal(parseDurationTextToMs('1:02:05'), 3725000);
  assert.equal(parseDurationTextToMs('bad'), 0);
  assert.equal(
    validateRadioArtUrl('https://lh3.googleusercontent.com/abc=w544-h544-l90-rj'),
    'https://lh3.googleusercontent.com/abc=w544-h544-l90-rj',
  );
  assert.equal(validateRadioArtUrl('http://lh3.googleusercontent.com/abc'), null);
  assert.equal(validateRadioArtUrl('https://169.254.169.254/secret.png'), null);
});

test('extractYouTubeMusicRadioTracks extracts clean tracks and filters long mixes', () => {
  const payload = {
    contents: {
      items: [
        {
          playlistPanelVideoRenderer: {
            videoId: 'abc123DEF45',
            title: { runs: [{ text: 'Sanam Re' }] },
            longBylineText: {
              runs: [{ text: 'Arijit Singh' }, { text: ' • ' }, { text: 'Sanam Re' }, { text: ' • ' }, { text: '2016' }],
            },
            lengthText: { runs: [{ text: '5:10' }] },
            thumbnail: {
              thumbnails: [
                { url: 'https://lh3.googleusercontent.com/thumb=w120-h120-l90-rj', width: 120 },
              ],
            },
          },
        },
        {
          playlistPanelVideoRenderer: {
            videoId: 'mix999XYZ11',
            title: { runs: [{ text: '1 Hour Nonstop Mix' }] },
            longBylineText: { runs: [{ text: 'DJ Mix' }] },
            lengthText: { runs: [{ text: '58:00' }] },
          },
        },
      ],
    },
  };
  const tracks = extractYouTubeMusicRadioTracks(payload);
  assert.equal(tracks.length, 1);
  assert.equal(tracks[0].id, 'ytm_abc123DEF45');
  assert.equal(tracks[0].title, 'Sanam Re');
  assert.equal(tracks[0].artist, 'Arijit Singh');
  assert.equal(tracks[0].album, 'Sanam Re');
  assert.equal(tracks[0].durationMs, 310000);
  assert.ok(tracks[0].coverArtUrl?.includes('=w544-h544-l90-rj'));
});

test('pickBestDeezerArtist favors exact name and highest fan count', () => {
  const picked = pickBestDeezerArtist(
    [
      { id: 1, name: 'Arijit Singh', nb_fan: 50 },
      { id: 2, name: 'Arijit Singh', nb_fan: 234563 },
      { id: 3, name: 'Arijit Singh Tribute', nb_fan: 500000 },
    ],
    'Arijit Singh',
  );
  assert.equal(picked?.id, 2);
});

test('buildRadioStationSubtitle builds label from actual radio artists', () => {
  const subtitle = buildRadioStationSubtitle(
    [
      { ...sampleTrack, id: '1', artist: 'Ankit Tiwari' },
      { ...sampleTrack, id: '2', artist: 'Jubin Nautiyal' },
      { ...sampleTrack, id: '3', artist: 'Atif Aslam' },
    ],
    'Arijit Singh',
  );
  assert.equal(subtitle, 'With Arijit Singh, Ankit Tiwari, Jubin Nautiyal and more');
});
