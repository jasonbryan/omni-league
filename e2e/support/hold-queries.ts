import type { Page } from '@playwright/test';

const CONVEX_SOCKET = /\/api\/[^/]+\/sync$/;

interface Change {
  type: string;
  queryId: number;
  udfPath?: string;
}

interface Version {
  querySet: number;
  ts: string;
  identity: number;
}

interface ServerFrame {
  type?: string;
  success?: boolean;
  startVersion?: Version;
  endVersion?: Version;
  modifications?: Change[];
}

const parse = (message: string | Buffer): ServerFrame => JSON.parse(String(message)) as ServerFrame;

const changes = (message: string | Buffer): Change[] => parse(message).modifications ?? [];

const isAnswer = (change: Change): boolean =>
  change.type === 'QueryUpdated' || change.type === 'QueryFailed';

// A refused mutation changes no query result, so it is not part of the transitions that wait.
const isRefusedMutation = (message: string | Buffer): boolean => {
  const { type, success } = parse(message);
  return type === 'MutationResponse' && success === false;
};

type AnswerOrder = readonly (readonly string[])[];

interface HoldQueriesOptions {
  watchFromStart?: boolean;
  holdFromStart?: boolean;
  splitHeldAnswers?: boolean;
  firstAnswerOrder?: AnswerOrder;
}

interface HeldQueries {
  isHolding: () => boolean;
  release: () => void;
  watchNewSubscriptions: () => void;
  holdNextAnswer: () => void;
  socketsOpened: () => number;
}

// Convex accepts a Transition only at the client's current version (remote_query_set.js).
function inFirstAnswerOrder(order: AnswerOrder) {
  const orderedPaths = order.flat();
  const udfPaths = new Map<number, string>();
  const unanswered = new Set(orderedPaths);
  const collected: ServerFrame[] = [];
  let reordered = false;
  const groupOf = (change: Change) =>
    order.findIndex((group) => group.includes(udfPaths.get(change.queryId) ?? ''));
  return {
    watch: (change: Change) => {
      if (change.udfPath && orderedPaths.includes(change.udfPath)) {
        udfPaths.set(change.queryId, change.udfPath);
      }
    },
    pass: (message: string | Buffer): (string | Buffer)[] => {
      const frame = parse(message);
      if (reordered || frame.type !== 'Transition') return [message];
      const answered = (frame.modifications ?? []).filter(
        (change) => isAnswer(change) && groupOf(change) >= 0,
      );
      if (collected.length === 0 && answered.length === 0) return [message];
      collected.push(frame);
      for (const change of answered) unanswered.delete(udfPaths.get(change.queryId) ?? '');
      if (unanswered.size > 0) return [];
      reordered = true;
      const first = collected[0];
      const last = collected[collected.length - 1];
      const modifications = collected.flatMap((transition) => transition.modifications ?? []);
      return order.map((_, index) =>
        JSON.stringify({
          ...last,
          startVersion: index === 0 ? first.startVersion : last.endVersion,
          modifications: modifications.filter((change) => {
            const group = groupOf(change);
            return group === index || (index === 0 && group < 0);
          }),
        }),
      );
    },
  };
}

// Without splitHeldAnswers, later frames are kept too: Convex applies transitions in order.
export async function holdQueries(
  page: Page,
  udfPaths: readonly string[],
  {
    watchFromStart = true,
    holdFromStart = true,
    splitHeldAnswers = false,
    firstAnswerOrder,
  }: HoldQueriesOptions = {},
): Promise<HeldQueries> {
  let watching = watchFromStart;
  let armed = holdFromStart;
  const queryIds = new Set<number>();
  const kept: (string | Buffer)[] = [];
  let holding = false;
  let released = false;
  let sockets = 0;
  let release: () => void = () => undefined;
  await page.routeWebSocket(CONVEX_SOCKET, (ws) => {
    const server = ws.connectToServer();
    sockets += 1;
    const reorder = firstAnswerOrder && inFirstAnswerOrder(firstAnswerOrder);
    const heldAnswers = new Map<number, Change>();
    let lastTransition: ServerFrame | undefined;
    ws.onMessage((message) => {
      for (const change of changes(message)) {
        if (change.type !== 'Add' || !change.udfPath) continue;
        reorder?.watch(change);
        if (watching && udfPaths.includes(change.udfPath)) queryIds.add(change.queryId);
      }
      server.send(message);
    });
    const forward = (message: string | Buffer) => {
      const frame = parse(message);
      if (frame.type === 'Transition') lastTransition = frame;
      ws.send(message);
    };
    const withoutHeldAnswers = (message: string | Buffer): string | Buffer => {
      const frame = parse(message);
      if (frame.type !== 'Transition') return message;
      const modifications = (frame.modifications ?? []).filter((change) => {
        if (!queryIds.has(change.queryId)) return true;
        if (!isAnswer(change)) {
          heldAnswers.delete(change.queryId);
          return true;
        }
        heldAnswers.set(change.queryId, change);
        return false;
      });
      return JSON.stringify({ ...frame, modifications });
    };
    const receive = (message: string | Buffer) => {
      const answersHeldQuery = changes(message).some(
        (change) => change.type === 'QueryUpdated' && queryIds.has(change.queryId),
      );
      if (answersHeldQuery && armed && !released) holding = true;
      if (!holding) forward(message);
      else if (splitHeldAnswers) forward(withoutHeldAnswers(message));
      else if (isRefusedMutation(message)) forward(message);
      else kept.push(message);
    };
    release = () => {
      released = true;
      holding = false;
      if (heldAnswers.size > 0 && lastTransition) {
        // The client's current version is the only start it accepts (see inFirstAnswerOrder).
        forward(
          JSON.stringify({
            ...lastTransition,
            startVersion: lastTransition.endVersion,
            modifications: [...heldAnswers.values()],
          }),
        );
        heldAnswers.clear();
      }
      for (const frame of kept.splice(0)) ws.send(frame);
    };
    server.onMessage((message) => {
      for (const frame of reorder ? reorder.pass(message) : [message]) receive(frame);
    });
  });
  return {
    isHolding: () => holding,
    release: () => release(),
    watchNewSubscriptions: () => {
      watching = true;
    },
    holdNextAnswer: () => {
      armed = true;
    },
    socketsOpened: () => sockets,
  };
}

// Client frames after the first held one are kept too, because the query-set versions must stay in order.
