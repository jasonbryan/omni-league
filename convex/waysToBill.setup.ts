/// <reference types="vite/client" />
import { api } from './_generated/api';
import {
  accept,
  addMinor,
  freeAgentOf,
  inviteTo,
  place,
  promoteTeam,
  registerTeam,
  waitingWithRoom,
  type PaymentWorld,
} from './paymentWorld.setup';
import { TOURNAMENT_SLUGS } from './tournamentWorld.setup';

type Parent = PaymentWorld['parent'];

export interface Way {
  way: string;
  /** Answers the press itself, which a test can send more than once. */
  prepare: (world: PaymentWorld) => Promise<() => Promise<unknown>>;
}

export const ACCEPT: Way = {
  way: 'a player accepts an invite',
  prepare: async (world) => {
    const token = await inviteTo(world, world.player);
    return () => accept(world, world.player, token);
  },
};

export const ADD_MINOR: Way = {
  way: 'a guardian adds a minor',
  prepare: (world) => Promise.resolve(() => addMinor(world, world.captain)),
};

export const PLACE: Way = {
  way: 'an organizer places a free agent',
  prepare: async (world) => {
    const freeAgentId = await freeAgentOf(world, world.traveller);
    return () => place(world, freeAgentId);
  },
};

/** Every way an entry joins a team that is there already. */
export const waysToJoin = (parent: Parent): Way[] => [
  ACCEPT,
  {
    way: 'a guardian and their minor accept an invite',
    prepare: async (world) => {
      const token = await inviteTo(world, world.guardian);
      return () => accept(world, world.guardian, token, { minorName: 'Leo Ray' });
    },
  },
  {
    way: 'a guardian accepts an invite for their minor only',
    prepare: async (world) => {
      const token = await inviteTo(world, world.guardian);
      return () => accept(world, world.guardian, token, { joinSelf: false, minorName: 'Leo Ray' });
    },
  },
  ADD_MINOR,
  ...(parent === 'season' ? [PLACE] : []),
];

/** Every way a team takes a place. */
export const waysToTakeAPlace = (parent: Parent): Way[] => [
  {
    way: 'a captain registers a team',
    prepare: (world) => Promise.resolve(() => registerTeam(world, world.stranger)),
  },
  ...(parent === 'tournament'
    ? [
        {
          way: 'a captain registers a team on a page from before the waitlist',
          prepare: (world: PaymentWorld) =>
            Promise.resolve(() =>
              world
                .as(world.stranger)
                .mutation(api.teams.registerForTournament, { ...TOURNAMENT_SLUGS, name: 'Aces' }),
            ),
        },
      ]
    : []),
  {
    way: 'an organizer promotes a waiting team',
    prepare: async (world) => {
      const waitlistEntryId = await waitingWithRoom(world, { maximum: 3 });
      return () => promoteTeam(world, waitlistEntryId);
    },
  },
];
