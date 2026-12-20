import assert from 'node:assert/strict';
import test from 'node:test';
import { RECOMMENDED_PLAYLIST_CATALOG } from '../data/curatedPlaylists.ts';
import type { TrackItem } from '../types/playlist.ts';
import {
  buildSongRadioQueries,
  dedupeAndFilterRecommendations,
  getRecommendedPlaylists,
  splitTrackArtists,
  trackDedupKey,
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
