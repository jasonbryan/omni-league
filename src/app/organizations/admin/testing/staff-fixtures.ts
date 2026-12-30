export const NOW = Date.UTC(2026, 9, 11, 12, 0, 0);
export const DAY = 24 * 60 * 60 * 1000;

export const MEMBERS = [
  {
    membershipId: 'mem_1',
    name: 'Luis Herrera',
    email: 'luis.herrera@example.com',
    role: 'admin',
    leagueNames: [],
    leagueIds: [],
    programIds: [],
    isYou: false,
  },
  {
    membershipId: 'mem_2',
    name: 'Maya Okafor',
    email: 'maya.okafor@example.com',
    role: 'owner',
    leagueNames: [],
    leagueIds: [],
    programIds: [],
    isYou: true,
  },
  {
    membershipId: 'mem_3',
    name: 'Priya Natarajan',
    email: 'priya.natarajan@example.com',
    role: 'assigned',
    leagueNames: ['Sunday Reverse Coed 4s', 'Thursday Night Coed 2s'],
    leagueIds: ['lg_4s', 'lg_2s'],
    programIds: [],
    isYou: false,
  },
];

export const PENDING = [
  {
    inviteId: 'inv_dana',
    email: 'dana.whitlock@example.com',
    role: 'assigned',
    leagueNames: ['Wednesday Coed Slow-Pitch'],
    expiresAt: NOW + 12 * DAY,
  },
  {
    inviteId: 'inv_castillo',
    email: 'r.castillo@example.com',
    role: 'assigned',
    leagueNames: ['Coed 7v7 Rec'],
    expiresAt: NOW - 9 * DAY,
  },
];

export const LEAGUES = [
  {
    leagueId: 'lg_7v7',
    name: 'Coed 7v7 Rec',
    slug: 'coed-7v7-rec',
    sportName: 'Soccer',
    status: 'published',
    locationNames: ['A'],
  },
  {
    leagueId: 'lg_4s',
    name: 'Sunday Reverse Coed 4s',
    slug: 'sunday-reverse-coed-4s',
    sportName: 'Beach volleyball',
    status: 'draft',
    locationNames: ['B'],
  },
  {
    leagueId: 'lg_2s',
    name: 'Thursday Night Coed 2s',
    slug: 'thursday-night-coed-2s',
    sportName: 'Beach volleyball',
    status: 'draft',
    locationNames: ['B'],
  },
  {
    leagueId: 'lg_slow',
    name: 'Wednesday Coed Slow-Pitch',
    slug: 'wednesday-coed-slow-pitch',
    sportName: 'Softball',
    status: 'draft',
    locationNames: ['C'],
  },
];

export const TOURNAMENTS = [
  {
    tournamentId: 'tn_gulf',
    programId: 'pg_gulf',
    name: 'Gulf Coast Beach Open',
    slug: 'gulf-coast-beach-open',
    startDate: '2027-01-16',
    endDate: '2027-01-17',
    status: 'published',
  },
  {
    tournamentId: 'tn_winter',
    programId: 'pg_winter',
    name: 'Winter Doubles Classic',
    slug: 'winter-doubles-classic',
    startDate: '2027-02-06',
    endDate: '2027-02-06',
    status: 'draft',
  },
];

export const CAMPS = [
  {
    campId: 'cp_junior',
    programId: 'pg_junior',
    name: 'Junior Beach Volleyball Camp',
    slug: 'junior-beach-volleyball-camp',
    minimumAge: 9,
    maximumAge: 14,
    status: 'draft',
  },
  {
    campId: 'cp_fall',
    programId: 'pg_fall',
    name: 'Fall Break Camp',
    slug: 'fall-break-camp',
    minimumAge: 10,
    maximumAge: 16,
    status: 'draft',
  },
];

export const TRAINING = [
  {
    trainingId: 'tr_serving',
    programId: 'pg_serving',
    name: 'Tuesday Serving Clinic',
    slug: 'tuesday-serving-clinic',
    coachNames: ['Dana Ruiz'],
    status: 'draft',
  },
  {
    trainingId: 'tr_passing',
    programId: 'pg_passing',
    name: 'Adult Passing Clinic',
    slug: 'adult-passing-clinic',
    coachNames: ['Lee Park'],
    minimumAge: 16,
    status: 'draft',
  },
];
