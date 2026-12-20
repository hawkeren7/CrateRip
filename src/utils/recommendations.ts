import type { TrackItem } from '../types/playlist.ts';

export type RecommendationMoodId =
  | 'for_you'
  | 'trending'
  | 'chill'
  | 'hiphop'
  | 'electronic'
  | 'indie'
  | 'rock'
  | 'rnb'
  | 'acoustic'
  | 'workout';

export interface RecommendationMood {
  id: RecommendationMoodId;
  label: string;
  queries: string[];
}

export const RECOMMENDATION_MOODS: RecommendationMood[] = [
  {
    id: 'for_you',
    label: 'For You',
    queries: [
      'The Weeknd',
      'Tame Impala',
      'SZA',
      'Fred again',
      'Billie Eilish',
      'Frank Ocean',
    ],
  },
  {
    id: 'trending',
    label: 'Trending',
    queries: [
      'Sabrina Carpenter',
      'Kendrick Lamar',
      'Chappell Roan',
      'Bruno Mars',
      'Dua Lipa',
      'Travis Scott',
    ],
  },
  {
    id: 'chill',
    label: 'Chill',
    queries: [
      'Khruangbin',
      'Men I Trust',
      'Cigarettes After Sex',
      'Nujabes',
      'Lofi chill beats',
      'Clairo',
    ],
  },
  {
    id: 'hiphop',
    label: 'Hip-Hop',
    queries: [
      'J. Cole',
      'Tyler the Creator',
      'Metro Boomin',
      'Don Toliver',
      'A$AP Rocky',
      'Future',
    ],
  },
  {
    id: 'electronic',
    label: 'Electronic',
    queries: [
      'Daft Punk',
      'RÜFÜS DU SOL',
      'ODESZA',
      'Disclosure',
      'Kaytranada',
      'Jamie xx',
    ],
  },
  {
    id: 'indie',
    label: 'Indie & Alt',
    queries: [
      'Arctic Monkeys',
      'Mac DeMarco',
      'Vampire Weekend',
      'Phoebe Bridgers',
      'The Strokes',
      'Dayglow',
    ],
  },
  {
    id: 'rock',
    label: 'Rock',
    queries: [
      'Fleetwood Mac',
      'Foo Fighters',
      'Linkin Park',
      'Queens of the Stone Age',
      'Paramore',
      'Red Hot Chili Peppers',
    ],
  },
  {
    id: 'rnb',
    label: 'R&B',
    queries: [
      'Daniel Caesar',
      'Brent Faiyaz',
      'H.E.R.',
      'Anderson .Paak',
      'Summer Walker',
      'Khalid',
    ],
  },
  {
    id: 'acoustic',
    label: 'Acoustic',
    queries: [
      'Bon Iver',
      'Noah Kahan',
      'John Mayer',
      'Hozier',
      'Iron & Wine',
      'Fleet Foxes',
    ],
  },
  {
    id: 'workout',
    label: 'Workout',
    queries: [
      'Calvin Harris',
      'Denzel Curry',
      'Skrillex',
      'Imagine Dragons',
      'Peggy Gou',
      'Kanye West',
    ],
  },
];

function primaryArtist(artistLine: string): string {
  return artistLine.split(',')[0]?.trim() || artistLine.trim();
}

export function trackDedupKey(title: string, artist: string): string {
  const normTitle = title
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
    .replace(/[^a-z0-9]/g, '');
  const normArtist = primaryArtist(artist)
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  return `${normTitle}::${normArtist}`;
}

export function buildRecommendationQueries(params: {
  moodId: RecommendationMoodId;
  likedTracks: TrackItem[];
  recentTracks: TrackItem[];
  seedQuery?: string | null;
  seedTrack?: TrackItem | null;
  variation?: number;
}): { queries: string[]; basisLabel: string } {
  const variation = Math.max(0, Math.floor(params.variation ?? 0));
  const customSeed = (params.seedQuery ?? '').trim();

  if (customSeed.length >= 2) {
    return {
      queries: [
        customSeed,
        `${customSeed} mix`,
      ].slice(0, 2),
      basisLabel: `Recommendations for “${customSeed}”`,
    };
  }

  if (params.seedTrack) {
    const artist = primaryArtist(params.seedTrack.artist);
    const title = params.seedTrack.title.trim();
    const queries = Array.from(
      new Set([artist, `${artist} ${title}`, params.seedTrack.album].filter(Boolean)),
    ).slice(0, 3);
    return {
      queries,
      basisLabel: `More like “${title}” by ${artist}`,
    };
  }

  if (params.moodId === 'for_you') {
    const artistPool: string[] = [];
    const seenArtists = new Set<string>();
    for (const track of [...params.likedTracks, ...params.recentTracks]) {
      const artist = primaryArtist(track.artist);
      const norm = artist.toLowerCase();
      if (artist.length >= 2 && !seenArtists.has(norm)) {
        seenArtists.add(norm);
        artistPool.push(artist);
      }
    }

    if (artistPool.length > 0) {
      const picked: string[] = [];
      const count = Math.min(3, artistPool.length);
      for (let i = 0; i < count; i++) {
        picked.push(artistPool[(variation * 2 + i) % artistPool.length]);
      }
      const basisNames = picked.slice(0, 2).join(', ');
      return {
        queries: picked,
        basisLabel:
          params.likedTracks.length > 0
            ? `Based on ${basisNames} and your library`
            : `Based on your recent listens (${basisNames})`,
      };
    }
  }

  const mood =
    RECOMMENDATION_MOODS.find((m) => m.id === params.moodId) ??
    RECOMMENDATION_MOODS[0];
  const pool = mood.queries;
  const picked: string[] = [];
  for (let i = 0; i < Math.min(3, pool.length); i++) {
    picked.push(pool[(variation * 3 + i) % pool.length]);
  }
  return {
    queries: picked,
    basisLabel:
      mood.id === 'for_you'
        ? 'Starter studio picks · Like or play songs to personalize'
        : `${mood.label} picks refreshed from catalog`,
  };
}

export function roundRobinMergeTracks(groups: TrackItem[][]): TrackItem[] {
  const maxLen = groups.reduce((acc, g) => Math.max(acc, g.length), 0);
  const merged: TrackItem[] = [];
  for (let i = 0; i < maxLen; i++) {
    for (const group of groups) {
      if (i < group.length) {
        merged.push(group[i]);
      }
    }
  }
  return merged;
}

export function dedupeAndFilterRecommendations(
  tracks: TrackItem[],
  excludeIds: Set<string>,
  excludeKeys: Set<string>,
  limit = 12,
): TrackItem[] {
  const safeLimit = Math.max(1, Math.min(24, limit));
  const seenIds = new Set<string>(excludeIds);
  const seenKeys = new Set<string>(excludeKeys);
  const out: TrackItem[] = [];

  for (const track of tracks) {
    if (seenIds.has(track.id)) continue;
    const key = trackDedupKey(track.title, track.artist);
    if (seenKeys.has(key)) continue;
    seenIds.add(track.id);
    seenKeys.add(key);
    out.push({ ...track, trackNumber: out.length + 1 });
    if (out.length >= safeLimit) break;
  }

  return out;
}

export function normalizeRecentSearches(
  history: string[],
  nextQuery: string,
  maxItems = 6,
): string[] {
  const trimmed = nextQuery.trim().replace(/\s+/g, ' ');
  if (trimmed.length < 2) return history.slice(0, maxItems);
  const lower = trimmed.toLowerCase();
  const filtered = history.filter((item) => item.toLowerCase() !== lower);
  return [trimmed, ...filtered].slice(0, maxItems);
}

const RELATED_ARTIST_MAP: Record<string, string[]> = {
  'the weeknd': ['Daft Punk', 'Frank Ocean', 'Travis Scott', 'Brent Faiyaz', 'SZA'],
  'sza': ['Frank Ocean', 'Daniel Caesar', 'Summer Walker', 'Kendrick Lamar', 'Brent Faiyaz'],
  'tame impala': ['Pond', 'Unknown Mortal Orchestra', 'Mac DeMarco', 'MGMT', 'Empire of the Sun'],
  'daft punk': ['Justice', 'Kavinsky', 'Disclosure', 'Kaytranada', 'Parcels'],
  'kendrick lamar': ['J. Cole', 'Baby Keem', 'Anderson .Paak', 'Schoolboy Q', 'Vince Staples'],
  'drake': ['Future', '21 Savage', 'Travis Scott', 'Brent Faiyaz', 'Don Toliver'],
  'travis scott': ['Don Toliver', 'Metro Boomin', 'Playboi Carti', 'Future', 'A$AP Rocky'],
  'frank ocean': ['Daniel Caesar', 'Steve Lacy', 'Tyler the Creator', 'SZA', 'Solange'],
  'billie eilish': ['Finneas', 'Lorde', 'Clairo', 'Olivia Rodrigo', 'Lana Del Rey'],
  'arctic monkeys': ['The Strokes', 'Cage the Elephant', 'Tame Impala', 'The Neighbourhood', 'Franz Ferdinand'],
  'coldplay': ['Keane', 'Snow Patrol', 'OneRepublic', 'Imagine Dragons', 'Radiohead'],
  'taylor swift': ['Sabrina Carpenter', 'Gracie Abrams', 'Olivia Rodrigo', 'Lorde', 'Bleachers'],
  'sabrina carpenter': ['Chappell Roan', 'Dua Lipa', 'Olivia Rodrigo', 'Ariana Grande', 'Charli xcx'],
  'dua lipa': ['Calvin Harris', 'Sabrina Carpenter', 'Kylie Minogue', 'Jessie Ware', 'Tove Lo'],
  'bruno mars': ['Anderson .Paak', 'Silk Sonic', 'The Weeknd', 'Mark Ronson', 'Pharrell Williams'],
  'arijit singh': ['Pritam', 'Atif Aslam', 'Vishal-Shekhar', 'Shreya Ghoshal', 'A.R. Rahman'],
  'pritam': ['Arijit Singh', 'Vishal-Shekhar', 'Amit Trivedi', 'Shankar-Ehsaan-Loy', 'Mohit Chauhan'],
  'a.r. rahman': ['Arijit Singh', 'Amit Trivedi', 'Anirudh Ravichander', 'Shankar-Ehsaan-Loy', 'Hariharan'],
  'fred again': ['Four Tet', 'Skrillex', 'Jamie xx', 'Bicep', 'Overmono'],
  'khruangbin': ['Men I Trust', 'Parcels', 'Hermanos Gutierrez', 'Skinshape', 'Toro y Moi'],
  'cigarettes after sex': ['Beach House', 'Mazzy Star', 'Slowdive', 'Men I Trust', 'The xx'],
  'fleetwood mac': ['Eagles', 'Steely Dan', 'Elton John', 'Tom Petty', 'Tame Impala'],
  'linkin park': ['Deftones', 'Bring Me The Horizon', 'Paramore', 'Foo Fighters', 'System Of A Down'],
};

export function splitTrackArtists(artistLine: string): string[] {
  const cleaned = artistLine
    .replace(/\b(?:feat|ft|featuring)\b\.?/gi, ',')
    .replace(/[&×]/g, ',');
  const seen = new Set<string>();
  const out: string[] = [];
  for (const part of cleaned.split(',')) {
    const trimmed = part.trim();
    const key = trimmed.toLowerCase();
    if (trimmed.length >= 2 && !seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out.length > 0 ? out : [artistLine.trim()].filter(Boolean);
}

export function buildSongRadioQueries(
  seedTrack: TrackItem,
  variation = 0,
): { queries: string[]; stationSubtitle: string } {
  const safeVariation = Math.max(0, Math.floor(variation));
  const artists = splitTrackArtists(seedTrack.artist);
  const mainArtist = artists[0] || seedTrack.artist.trim();
  const mainLower = mainArtist.toLowerCase();

  const related = RELATED_ARTIST_MAP[mainLower] ?? [];
  const candidates: string[] = [];
  const seen = new Set<string>();

  const pushUnique = (q: string) => {
    const trimmed = q.trim();
    const key = trimmed.toLowerCase();
    if (trimmed.length >= 2 && !seen.has(key)) {
      seen.add(key);
      candidates.push(trimmed);
    }
  };

  // Combine featured collaborators and related artists into one rotating pool so Refresh Mix changes queries
  const affinityPool: string[] = [];
  const seenAffinity = new Set<string>();
  for (const name of [...artists.slice(1), ...related]) {
    const trimmed = name.trim();
    const key = trimmed.toLowerCase();
    if (trimmed.length >= 2 && !seenAffinity.has(key)) {
      seenAffinity.add(key);
      affinityPool.push(trimmed);
    }
  }
  if (affinityPool.length > 0) {
    const offset = (safeVariation * 2) % affinityPool.length;
    for (let i = 0; i < affinityPool.length; i++) {
      pushUnique(affinityPool[(offset + i) % affinityPool.length]);
    }
  }
  pushUnique(mainArtist);
  pushUnique(`${mainArtist} essentials`);
  if (seedTrack.album && seedTrack.album.toLowerCase() !== 'single') {
    pushUnique(seedTrack.album);
  }

  // Fallback mood-adjacent seeds when artist has no explicit affinity list
  if (candidates.length < 3) {
    const titleWords = seedTrack.title
      .replace(/\([^)]*\)|\[[^\]]*\]/g, '')
      .trim();
    if (titleWords.length >= 3) {
      pushUnique(`${titleWords} radio`);
    }
    const moodFallback =
      RECOMMENDATION_MOODS[safeVariation % RECOMMENDATION_MOODS.length];
    pushUnique(moodFallback.queries[safeVariation % moodFallback.queries.length]);
  }

  const picked = candidates.slice(0, 3);
  const subtitleParts = [mainArtist, ...artists.slice(1, 2), ...related.slice(0, 2)].filter(
    (v, i, arr) => arr.findIndex((x) => x.toLowerCase() === v.toLowerCase()) === i,
  );
  const stationSubtitle =
    subtitleParts.length > 1
      ? `With ${subtitleParts.slice(0, 3).join(', ')} and more`
      : `Based on ${mainArtist} and similar sounds`;

  return { queries: picked, stationSubtitle };
}

export type PlaylistRecCategory =
  | 'for_you'
  | 'all'
  | 'pop'
  | 'chill'
  | 'hiphop'
  | 'electronic'
  | 'indie'
  | 'rock'
  | 'rnb'
  | 'focus'
  | 'workout'
  | 'throwbacks';

export const PLAYLIST_REC_CATEGORIES: Array<{
  id: PlaylistRecCategory;
  label: string;
}> = [
  { id: 'for_you', label: 'For You' },
  { id: 'all', label: 'All' },
  { id: 'pop', label: 'Pop' },
  { id: 'chill', label: 'Chill' },
  { id: 'hiphop', label: 'Hip-Hop' },
  { id: 'electronic', label: 'Electronic' },
  { id: 'indie', label: 'Indie & Alt' },
  { id: 'rock', label: 'Rock' },
  { id: 'rnb', label: 'R&B' },
  { id: 'focus', label: 'Focus' },
  { id: 'workout', label: 'Workout' },
  { id: 'throwbacks', label: 'Throwbacks' },
];

export interface PlaylistRecItem {
  id: string;
  title: string;
  subtitle: string;
  url: string;
  accentHex: string;
  genre: string;
  moodTags: PlaylistRecCategory[];
  keywords: string[];
}

export function getRecommendedPlaylists(params: {
  catalog: PlaylistRecItem[];
  category: PlaylistRecCategory;
  activeMoodId: RecommendationMoodId;
  likedTracks: TrackItem[];
  recentTracks: TrackItem[];
  recentPlaylistIds: Set<string>;
  variation?: number;
  limit?: number;
}): { playlists: PlaylistRecItem[]; basisLabel: string } {
  const safeLimit = Math.max(1, Math.min(16, params.limit ?? 8));
  const variation = Math.max(0, Math.floor(params.variation ?? 0));

  if (params.category !== 'for_you' && params.category !== 'all') {
    const filtered = params.catalog.filter((p) =>
      p.moodTags.includes(params.category),
    );
    const pool = filtered.length > 0 ? filtered : params.catalog;
    const rotated = pool.map(
      (_, i) => pool[(i + variation * 2) % pool.length],
    );
    const label =
      PLAYLIST_REC_CATEGORIES.find((c) => c.id === params.category)?.label ??
      params.category;
    return {
      playlists: rotated.slice(0, safeLimit),
      basisLabel: `${label} playlists picked for your mood`,
    };
  }

  if (params.category === 'all') {
    const rotated = params.catalog.map(
      (_, i) => params.catalog[(i + variation * 4) % params.catalog.length],
    );
    return {
      playlists: rotated.slice(0, safeLimit),
      basisLabel: 'Browse verified Spotify playlists across every mood & genre',
    };
  }

  // Personalized 'for_you' scoring from liked tracks, recent tracks, and current song mood tab
  const tasteText = [...params.likedTracks, ...params.recentTracks]
    .slice(0, 30)
    .map((t) => `${t.artist} ${t.title} ${t.album}`.toLowerCase())
    .join(' ');

  const moodTagMap: Record<RecommendationMoodId, PlaylistRecCategory[]> = {
    for_you: ['pop', 'chill', 'rnb'],
    trending: ['pop', 'hiphop'],
    chill: ['chill', 'focus'],
    hiphop: ['hiphop', 'workout'],
    electronic: ['electronic', 'workout'],
    indie: ['indie', 'chill'],
    rock: ['rock', 'throwbacks'],
    rnb: ['rnb', 'chill'],
    acoustic: ['chill', 'focus', 'indie'],
    workout: ['workout', 'electronic', 'hiphop'],
  };

  const preferredTags = new Set(moodTagMap[params.activeMoodId] ?? []);
  const scored = params.catalog.map((item, idx) => {
    let score = 0;
    for (const tag of item.moodTags) {
      if (preferredTags.has(tag)) score += 3;
    }
    if (tasteText.length > 0) {
      for (const kw of item.keywords) {
        if (tasteText.includes(kw.toLowerCase())) score += 4;
      }
    }
    if (!params.recentPlaylistIds.has(item.id)) {
      score += 2;
    }
    // Deterministic gentle rotation on Refresh
    const tie = ((idx + variation * 5) % params.catalog.length) * 0.05;
    return { item, score: score + (params.catalog.length - tie) * 0.01 };
  });

  scored.sort((a, b) => b.score - a.score);
  const hasPersonal =
    params.likedTracks.length > 0 || params.recentTracks.length > 0;
  const rotatedStart =
    scored.length > safeLimit ? (variation * 3) % scored.length : 0;
  const picked: PlaylistRecItem[] = [];
  for (let i = 0; i < Math.min(safeLimit, scored.length); i++) {
    picked.push(scored[(rotatedStart + i) % scored.length].item);
  }

  return {
    playlists: picked,
    basisLabel: hasPersonal
      ? 'Matched to your liked songs, recent listens & active mood'
      : 'Curated starter playlists · Like or play songs to personalize',
  };
}
