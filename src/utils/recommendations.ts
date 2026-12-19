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
