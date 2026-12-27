import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, posix } from 'node:path';
import { describe, it } from 'node:test';
import {
  ALWAYS,
  AREAS,
  OFFLINE_QUERY_GROUP_SPECS,
  ROUTE_SPECS,
  buildImportGraph,
  deriveSessionSpecs,
  findLeagueManagementPageSpecs,
  readRouteTable,
  routeSpecsFor,
  selectSpecs,
} from './e2e-affected.mjs';

const repoRoot = join(import.meta.dirname, '..');
const sessionSpecs = deriveSessionSpecs(repoRoot);
const pr = { event: 'pull_request', base: 'main' };
const FULL = 'FULL';
const read = (file) => readFileSync(join(repoRoot, file), 'utf8');
const specFile = (name) => `e2e/${name}.spec.ts`;
const CLIENT_ROUTE_FILES = [
  'src/app/app.routes.ts',
  'src/app/app.routes.app.ts',
  'src/app/app.routes.invites.ts',
  'src/app/app.routes.organizations.ts',
  'src/app/app.routes.verify-email.ts',
  'src/app/app.routes.reset-password.ts',
];
const ROUTE_TABLE_FILES = [...CLIENT_ROUTE_FILES, 'src/app/app.routes.server.ts'];
const withAlways = (...filters) => [...new Set([...ALWAYS, ...filters])].sort();

/**
 * @param {string[]} files
 * @param {string} [root]
 * @returns {string[]}
 */
function specsFor(files, root = repoRoot) {
  const selection = selectSpecs(files, { ...pr, root, sessionSpecs, warn: () => {} });
  return selection.scope === 'full' ? [FULL] : selection.specs;
}

/**
 * @param {Record<string, string>} files
 * @param {(root: string) => void} body
 */
function withRepo(files, body) {
  const root = mkdtempSync(join(tmpdir(), 'e2e-affected-app-'));
  try {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(join(root, dirname(path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    body(root);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
}

/** @param {string} dir @returns {string[]} */
function filesUnder(dir) {
  return readdirSync(join(repoRoot, dir), { withFileTypes: true }).flatMap((entry) => {
    const path = `${dir}/${entry.name}`;
    return entry.isDirectory() ? filesUnder(path) : [path];
  });
}

const isUnitTestFile = (file) => /\.spec\.ts$/.test(file) || file.includes('/testing/');
const appSources = filesUnder('src/app')
  .filter((file) => file.endsWith('.ts') && !isUnitTestFile(file))
  .sort();

const specNames = ['e2e', 'e2e/harness'].flatMap((dir) =>
  readdirSync(join(repoRoot, dir))
    .filter((name) => name.endsWith('.spec.ts'))
    .map((name) => `${dir}/${name}`),
);

describe('the league management page specs', () => {
  const found = findLeagueManagementPageSpecs(repoRoot);

  const OPEN_THE_PAGE = [
    'after-sign-in',
    'accept-invite',
    'app-home',
    'organization-leagues',
    'touch-targets',
    'validate-on-blur',
    'league-management',
    'league-management-details',
    'league-management-mockup',
    'league-management-publish',
  ];

  it('finds the 10 specs that open the page today', () => {
    for (const name of OPEN_THE_PAGE) assert.ok(found.includes(specFile(name)), name);
  });

  it('takes a spec with both an organization admin path and a league segment, built from variables or not', () => {
    withRepo(
      {
        'e2e/literal.spec.ts': "await page.goto('/app/organizations/x/leagues/y');\n",
        'e2e/variable.spec.ts':
          'const base = `/app/organizations/${slug}`;\nawait page.goto(`${base}/leagues/${COED}`);\n',
        'e2e/dollar.spec.ts': "const a = '/app/organizations/';\nconst b = '/leagues/$';\n",
        'e2e/harness/h.spec.ts': "const a = '/app/organizations/';\nconst b = '/leagues/z';\n",
      },
      (root) => {
        assert.deepEqual(findLeagueManagementPageSpecs(root), [
          'e2e/dollar.spec.ts',
          'e2e/harness/h.spec.ts',
          'e2e/literal.spec.ts',
          'e2e/variable.spec.ts',
        ]);
      },
    );
  });

  it('skips the public league page, the leagues list, and a spec with only one of the strings', () => {
    withRepo(
      {
        'e2e/public.spec.ts': 'await page.goto(`${tenant.path}/leagues/${slug}`);\n',
        'e2e/list.spec.ts': "await page.goto('/app/organizations/x/leagues');\n",
        'e2e/other.spec.ts': "await page.goto('/app/organizations/x');\n",
        'e2e/segment.spec.ts': "await page.goto('/leagues/1/');\n",
        'e2e/harness/readme.ts': 'export {};\n',
      },
      (root) => {
        assert.deepEqual(findLeagueManagementPageSpecs(root), []);
      },
    );
  });

  it('runs those specs for every non-test file under src/app/organizations/league/', () => {
    const files = appSources.filter((file) => file.startsWith('src/app/organizations/league/'));
    assert.ok(files.length >= 10, files.join(', '));
    for (const file of files) {
      const specs = specsFor([file]);
      assert.ok(!specs.includes(FULL), file);
      for (const spec of found) assert.ok(specs.includes(spec), `${file}: ${spec}`);
    }
  });

  it('keeps the unit specs and test doubles of the league management page out of the e2e run', () => {
    assert.deepEqual(specsFor(['src/app/organizations/league/league-page.spec.ts']), withAlways());
    assert.deepEqual(
      specsFor(['src/app/organizations/league/testing/league-fixtures.ts']),
      withAlways(),
    );
  });
});

describe('the specs of the importers outside a hand rule', () => {
  it('runs the specs of the pages that show the season dates', () => {
    const specs = specsFor(['src/app/organizations/league/season-dates.ts']);
    for (const name of ['organization-page', 'sport-view', 'league-page', 'season-page']) {
      assert.ok(specs.includes(specFile(name)), name);
    }
  });

  it('runs the specs of the admin leagues page and create form for the league path helper', () => {
    const specs = specsFor(['src/app/organizations/league/league-path.ts']);
    for (const name of [
      'organization-leagues',
      'organization-leagues-mockup',
      'validate-on-blur',
    ]) {
      assert.ok(specs.includes(specFile(name)), name);
    }
  });

  it('runs the league management specs for the admin files that league files import', () => {
    const league = findLeagueManagementPageSpecs(repoRoot);
    for (const name of [
      'league-division',
      'league-division-fields',
      'admin-alert',
      'button-classes',
      'admin-sidebar',
      'admin-path',
      'league-form',
    ]) {
      const specs = specsFor([`src/app/organizations/admin/${name}.ts`]);
      for (const spec of league) assert.ok(specs.includes(spec), `${name}: ${spec}`);
    }
  });

  describe('every hand rule in src/app', () => {
    /** @type {Record<string, string>} */
    const IMPORTER_EXCEPTIONS = {};

    const importerEdge = /(?:\bfrom\s*|\bimport\s*\(?\s*)(['"`])(\.{1,2}\/[^'"`\n$]*)\1/g;
    const candidates = (base) => [`${base}.ts`, `${base}/index.ts`, base];

    /** Written apart from the tracing: each non-test importer of a file, by a scan of the static specifiers. */
    function staticImporters() {
      const files = new Set(
        [...filesUnder('src'), ...filesUnder('e2e')].filter((file) => file.endsWith('.ts')),
      );
      /** @type {Map<string, Set<string>>} */
      const importers = new Map();
      for (const file of files) {
        if (!file.startsWith('src/app/') || isUnitTestFile(file)) continue;
        if (ROUTE_TABLE_FILES.includes(file)) continue;
        for (const match of read(file).matchAll(importerEdge)) {
          const base = posix.normalize(posix.join(posix.dirname(file), match[2]));
          const target = candidates(base).find((candidate) => files.has(candidate));
          if (target === undefined || target === file) continue;
          const set = importers.get(target) ?? new Set();
          set.add(file);
          importers.set(target, set);
        }
      }
      return importers;
    }

    const importers = staticImporters();
    const ruleOf = (file) => AREAS.find((area) => area.test(file));
    const isHandRule = (rule) => rule !== undefined && (rule.specs.length > 0 || rule.derive);

    /** @param {string[]} files */
    function checkImporters(files) {
      let checked = 0;
      for (const file of files) {
        const rule = ruleOf(file);
        if (!isHandRule(rule)) continue;
        for (const importer of importers.get(file) ?? []) {
          const importerRule = ruleOf(importer);
          if (!isHandRule(importerRule) || importerRule === rule) continue;
          checked += 1;
          const key = `${file} <- ${importer}`;
          const own = specsFor([file]);
          const theirs = specsFor([importer]);
          if (key in IMPORTER_EXCEPTIONS) {
            assert.ok(IMPORTER_EXCEPTIONS[key].length > 0, key);
            continue;
          }
          if (theirs.includes(FULL)) {
            assert.deepEqual(own, [FULL], `${key}: the importer runs the full suite`);
          } else {
            for (const spec of theirs) assert.ok(own.includes(spec), `${key}: ${spec}`);
          }
        }
      }
      return checked;
    }

    it('selects at least the specs of each ruled importer outside its own match', () => {
      assert.ok(checkImporters(appSources) > 50);
    });

    it('does so for every file under src/app/organizations/league/', () => {
      const files = appSources.filter((file) => file.startsWith('src/app/organizations/league/'));
      assert.ok(checkImporters(files) > 0);
    });

    it('lists no exception today, and each one it lists carries a reason', () => {
      assert.deepEqual(Object.keys(IMPORTER_EXCEPTIONS), []);
    });

    const OPTED_OUT_AREAS = [
      'notifications page',
      'offline saved queries',
      'route table',
      'server route table',
    ];
    const NOTIFICATION_FILES = [
      'src/app/notifications/notifications-page.ts',
      'src/app/notifications/push-device.ts',
      'src/app/notifications/push-subscription-lifecycle.ts',
      'src/app/notifications/test-notification.ts',
    ];
    const optedOutAreas = AREAS.filter((area) => area.widen === false);
    const filesOf = (area) => appSources.filter((file) => area.test(file));

    /**
     * @param {Map<string, Set<string>>} importerMap
     * @returns {string[]}
     */
    function optOutProblems(importerMap) {
      const problems = [];
      for (const area of optedOutAreas) {
        for (const file of filesOf(area)) {
          for (const importer of importerMap.get(file) ?? []) {
            if (area.test(importer) || !isHandRule(ruleOf(importer))) continue;
            problems.push(`${importer} has a rule and imports ${file}`);
          }
        }
      }
      return problems;
    }

    /**
     * @param {string} importer
     * @param {string} file
     * @returns {Map<string, Set<string>>}
     */
    function withEdge(importer, file) {
      const copy = new Map([...importers].map(([key, set]) => [key, new Set(set)]));
      copy.set(file, new Set([...(copy.get(file) ?? []), importer]));
      return copy;
    }

    it('opts out of the importer specs only for the route tables, the saved query list, and the notifications page, which a full-suite file imports', () => {
      assert.deepEqual(optedOutAreas.map((area) => area.name).sort(), OPTED_OUT_AREAS);
      assert.deepEqual(optOutProblems(importers), []);
    });

    it('matches at least one file in each opted-out area, and the four notifications files', () => {
      for (const area of optedOutAreas) assert.ok(filesOf(area).length > 0, area.name);
      const notifications = optedOutAreas.find((area) => area.name === 'notifications page');
      for (const file of NOTIFICATION_FILES) assert.ok(filesOf(notifications).includes(file), file);
    });

    for (const file of NOTIFICATION_FILES.slice(1)) {
      it(`reports a file with a rule that imports ${posix.basename(file)}`, () => {
        assert.deepEqual(optOutProblems(withEdge('src/app/teams/team-page.ts', file)), [
          `src/app/teams/team-page.ts has a rule and imports ${file}`,
        ]);
      });
    }

    it('reports no problem for an import between two files of the notifications folder', () => {
      const edge = withEdge(
        'src/app/notifications/test-notification.ts',
        'src/app/notifications/push-subscription-lifecycle.ts',
      );
      assert.deepEqual(optOutProblems(edge), []);
    });

    it('reports no problem for a file with no rule that imports a notifications file', () => {
      const edge = withEdge(
        'src/app/core/auth/auth.service.ts',
        'src/app/notifications/push-device.ts',
      );
      assert.deepEqual(optOutProblems(edge), []);
    });

    it('follows importers inside the same rule to the importers outside it', () => {
      withRepo(
        {
          'src/app/invites/a.ts': 'export const a = 1;\n',
          'src/app/invites/b.ts': "import { a } from './a';\n",
          'src/app/find/c.ts': "import { b } from '../invites/b';\n",
        },
        (root) => {
          assert.deepEqual(
            specsFor(['src/app/invites/a.ts'], root),
            withAlways(
              specFile('accept-invite'),
              specFile('cache-key'),
              specFile('find-a-program'),
              specFile('find-organizations'),
            ),
          );
        },
      );
    });

    it('stops at an importer cycle between two rules', () => {
      withRepo(
        {
          'src/app/invites/a.ts': "import { b } from '../find/b';\nexport const a = 1;\n",
          'src/app/find/b.ts': "import { a } from '../invites/a';\nexport const b = 1;\n",
        },
        (root) => {
          assert.deepEqual(
            specsFor(['src/app/invites/a.ts'], root),
            withAlways(
              specFile('accept-invite'),
              specFile('cache-key'),
              specFile('find-a-program'),
              specFile('find-organizations'),
            ),
          );
        },
      );
    });

    it('runs the full suite when an importer with no rule ends at a file with no importer', () => {
      withRepo(
        {
          'src/app/invites/a.ts': 'export const a = 1;\n',
          'src/app/util/b.ts': "import { a } from '../invites/a';\n",
        },
        (root) => {
          assert.deepEqual(specsFor(['src/app/invites/a.ts'], root), [FULL]);
        },
      );
    });

    it('takes the specs of an importer with no rule from the files that import it', () => {
      withRepo(
        {
          'src/app/invites/a.ts': 'export const a = 1;\n',
          'src/app/util/b.ts': "import { a } from '../invites/a';\n",
          'src/app/find/c.ts': "import { b } from '../util/b';\n",
        },
        (root) => {
          assert.deepEqual(
            specsFor(['src/app/invites/a.ts'], root),
            withAlways(
              specFile('accept-invite'),
              specFile('cache-key'),
              specFile('find-a-program'),
              specFile('find-organizations'),
            ),
          );
        },
      );
    });

    it('runs the full suite when the repo root is not known', () => {
      const selection = selectSpecs(['src/app/invites/accept-invite-page.ts'], {
        ...pr,
        warn: () => {},
      });
      assert.deepEqual(selection, { scope: 'full' });
    });

    it('adds nothing for an importer that is a unit spec or a test double', () => {
      withRepo(
        {
          'src/app/invites/a.ts': 'export const a = 1;\n',
          'src/app/util/a.spec.ts': "import '../invites/a';\n",
          'src/app/util/testing/double.ts': "import '../../invites/a';\n",
        },
        (root) => {
          assert.deepEqual(
            specsFor(['src/app/invites/a.ts'], root),
            withAlways(specFile('accept-invite')),
          );
        },
      );
    });
  });
});

describe('the admin area specs', () => {
  const ADMIN_FORM_SPECS = [
    'organization-details',
    'organization-leagues-division',
    'organization-leagues-custom-level',
  ];

  it('runs the details page and the create-league form specs for every admin area file', () => {
    for (const file of [
      'admin/admin-area.ts',
      'admin/admin-details.ts',
      'admin/admin-sidebar.ts',
      'admin/league-division-fields.ts',
      'admin/custom-level-panel.ts',
      'league/season-dates.ts',
    ]) {
      const specs = specsFor([`src/app/organizations/${file}`]);
      for (const name of ADMIN_FORM_SPECS)
        assert.ok(specs.includes(specFile(name)), `${file}: ${name}`);
    }
  });

  it('runs the division and custom level specs for the leagues page and its forms', () => {
    for (const file of ['admin-leagues', 'league-create-form', 'league-form']) {
      const specs = specsFor([`src/app/organizations/admin/${file}.ts`]);
      for (const name of ['organization-leagues-division', 'organization-leagues-custom-level']) {
        assert.ok(specs.includes(specFile(name)), `${file}: ${name}`);
      }
    }
  });
});

describe('the shared program page files', () => {
  it('runs the league, season, camp, and training page specs for the breadcrumb and the no-access view', () => {
    for (const name of ['program-breadcrumb', 'program-no-access']) {
      const specs = specsFor([`src/app/organizations/admin/${name}.ts`]);
      for (const spec of ['league-management', 'season-management', 'camp-page', 'training-page']) {
        assert.ok(specs.includes(specFile(spec)), `${name}: ${spec}`);
      }
    }
  });
});

describe('the shared files of the admin camp and training pages', () => {
  it('runs the specs of both pages for each file', () => {
    for (const name of [
      'program-frame',
      'program-nouns',
      'publish-program-dialog',
      'waitlist-promotion',
      'guardian-line',
    ]) {
      const specs = specsFor([`src/app/organizations/admin/${name}.ts`]);
      for (const spec of [
        'camp-page',
        'training-page',
        'organization-camps',
        'organization-training',
      ]) {
        assert.ok(specs.includes(specFile(spec)), `${name}: ${spec}`);
      }
    }
  });
});

describe('the admin camps and training tabs', () => {
  it('runs the specs of both tabs for each file they share', () => {
    for (const name of [
      'admin-program-tab',
      'program-tab',
      'program-create-form',
      'program-form',
    ]) {
      const specs = specsFor([`src/app/organizations/admin/${name}.ts`]);
      for (const spec of ['organization-camps', 'organization-training']) {
        assert.ok(specs.includes(specFile(spec)), `${name}: ${spec}`);
      }
    }
  });
});

describe('the admin camp page specs', () => {
  const CAMP_PAGE_FILES = [
    'camp-add-session-landing',
    'camp-context',
    'camp-management',
    'camp-page',
    'camp-path',
    'camp-registrants',
    'camp-session-form',
    'camp-session-form-state',
  ];

  it('runs the camp page and organization camps specs for every file of the admin camp page', () => {
    for (const name of CAMP_PAGE_FILES) {
      const specs = specsFor([`src/app/organizations/admin/${name}.ts`]);
      for (const spec of ['camp-page', 'organization-camps']) {
        assert.ok(specs.includes(specFile(spec)), `${name}: ${spec}`);
      }
    }
  });

  it('runs the camp page spec that the route table lists for the camp management file', () => {
    const file = 'src/app/organizations/admin/camp-management.ts';
    const graph = buildImportGraph(repoRoot);
    assert.ok(routeSpecsFor(file, { root: repoRoot, graph }).includes(specFile('camp-page')));
    assert.ok(specsFor([file]).includes(specFile('camp-page')));
  });
});

describe('the admin tournament page specs', () => {
  const TOURNAMENT_PAGE_FILES = [
    'tournament-context',
    'tournament-management',
    'tournament-page',
    'tournament-teams',
  ];

  it('runs the tournament page spec for every file of the admin tournament page', () => {
    for (const name of TOURNAMENT_PAGE_FILES) {
      const specs = specsFor([`src/app/organizations/admin/${name}.ts`]);
      assert.ok(specs.includes(specFile('tournament-page')), name);
    }
  });

  it('runs the tournament page spec for the bracket and pools panels', () => {
    for (const name of ['bracket-panel', 'pools-panel']) {
      const specs = specsFor([`src/app/organizations/admin/${name}.ts`]);
      assert.ok(specs.includes(specFile('tournament-page')), name);
    }
  });
});

describe('the admin sidebar counts specs', () => {
  it('runs the specs that hold the four count queries for admin-counts.ts', () => {
    const specs = specsFor(['src/app/organizations/admin/admin-counts.ts']);
    for (const spec of ['tournament-page', 'tournament-pools', 'camp-page', 'training-page']) {
      assert.ok(specs.includes(specFile(spec)), spec);
    }
  });
});

describe('the training page specs', () => {
  const TRAINING_ADMIN_FILES = [
    'training-context',
    'training-management',
    'training-page',
    'training-path',
    'training-registrants',
    'training-schedule-form',
    'training-schedule-form-state',
    'training-schedule-landing',
  ];

  it('runs the training page and organization training specs for every file of the admin training page', () => {
    for (const name of TRAINING_ADMIN_FILES) {
      const specs = specsFor([`src/app/organizations/admin/${name}.ts`]);
      for (const spec of ['training-page', 'organization-training']) {
        assert.ok(specs.includes(specFile(spec)), `${name}: ${spec}`);
      }
    }
  });

  it('runs the training page spec for the public training page and its content', () => {
    for (const file of [
      'src/app/organizations/public-training/public-training-content.ts',
      'src/app/organizations/public-training/public-training-page.ts',
    ]) {
      assert.ok(specsFor([file]).includes(specFile('training-page')), file);
    }
  });

  it('runs the training page and route preload specs for the public route, and the training page spec for the convex files', () => {
    assert.deepEqual(ROUTE_SPECS['organizations/:orgSlug/training/:trainingSlug'], [
      'training-page',
      'organization-route-preload',
    ]);
    for (const file of [
      'convex/trainings.ts',
      'convex/lib/trainingPublicList.ts',
      'convex/lib/trainingPattern.ts',
    ]) {
      assert.ok(specsFor([file]).includes(specFile('training-page')), file);
    }
  });
});

describe('the public program shared files', () => {
  const PAGE_SPECS = [
    'tournament-page',
    'cache-key',
    'camp-page',
    'camp-registration',
    'training-page',
    'training-registration',
    'training-registration-race',
  ];

  for (const file of ['public-program-names', 'public-program-path', 'public-program-skeleton']) {
    it(`selects exactly the tournament, camp, and training page specs for ${file}`, () => {
      const selection = selectSpecs([`src/app/organizations/public-program/${file}.ts`], {
        ...pr,
        root: repoRoot,
        sessionSpecs,
        warn: () => {},
        narrow: true,
      });

      assert.deepEqual(selection.specs, withAlways(...PAGE_SPECS.map(specFile)));
    });
  }
});

describe('the training registration race spec', () => {
  const RACE = specFile('training-registration-race');

  it('runs for the public training page, the register page, the admin waitlist, and the convex training files', () => {
    for (const file of [
      'src/app/organizations/public-training/public-training-content.ts',
      'src/app/organizations/register-training/register-training-page.ts',
      'src/app/organizations/register-training/register-training-state.ts',
      'src/app/organizations/admin/training-waitlist.ts',
      'convex/trainingWaitlist.ts',
      'convex/trainingRegistrations.ts',
      'convex/lib/trainingWaitlistQueue.ts',
      'convex/lib/trainingRegistrationRules.ts',
    ]) {
      assert.ok(specsFor([file]).includes(RACE), file);
    }
  });

  it('runs for the register route', () => {
    assert.ok(
      ROUTE_SPECS['app/organizations/:orgSlug/training/:trainingSlug/register'].includes(
        'training-registration-race',
      ),
    );
  });
});

describe('the route tables', () => {
  /**
   * Written apart from the rule: the route file's text with each `loadChildren: () => import('./file').then((m) => m.name)`
   * replaced by `children: [...]`, the body of that file's `export const name: Routes = [...]`.
   * @param {string} file
   * @returns {string}
   */
  function inlineLoadChildren(file) {
    const lazy =
      /\bloadChildren:\s*\(\)\s*=>\s*import\('(\.[^']+)'\)\.then\(\(m\)\s*=>\s*m\.(\w+)\)/g;
    return read(file).replace(lazy, (_, specifier, name) => {
      const target = `${posix.normalize(posix.join(posix.dirname(file), specifier))}.ts`;
      const body = inlineLoadChildren(target).match(
        new RegExp(String.raw`^export const ${name}: Routes = \[\n([\s\S]*?)^\];$`, 'm'),
      );
      assert.ok(body, `${target} exports no route array ${name}`);
      return `children: [\n${body[1]}]`;
    });
  }

  /**
   * Written apart from the rule: each `path:` of the file with the full path of its route, and the guards on that route.
   * @param {string} text
   * @returns {{ path: string, guards: string[], component: boolean }[]}
   */
  function readRoutes(text) {
    const source = text.replace(/^\s*\/\/.*$/gm, '');
    /** @type {{ path?: string, guards: string[], component?: boolean }[]} */
    const stack = [];
    const routes = [];
    const token = /\{|\}|\bpath:\s*'([^']*)'|\bcanActivate:\s*\[([^\]]*)\]|\bloadComponent:/g;
    for (const match of source.matchAll(token)) {
      if (match[0] === '{') {
        stack.push({ guards: [] });
      } else if (match[0] === '}') {
        stack.pop();
      } else if (match[0].startsWith('path')) {
        const top = stack.at(-1);
        assert.ok(top, 'a path outside a route object');
        top.path = match[1];
        const full = stack.filter((route) => route.path !== undefined).map((route) => route.path);
        routes.push({ path: full.join('/'), guards: top.guards, node: top });
      } else if (match[0] === 'loadComponent:') {
        const top = stack.at(-1);
        assert.ok(top, 'a loadComponent outside a route object');
        top.component = true;
      } else {
        stack.at(-1)?.guards.push(...match[2].split(',').map((name) => name.trim()));
      }
    }
    return routes.map(({ path, guards, node }) => ({
      path,
      guards,
      component: node.component === true,
    }));
  }

  const routes = readRoutes(inlineLoadChildren('src/app/app.routes.ts'));
  const ownPaths = (table) => [...new Set([...table.values()].flat())].sort();

  const GUARD_SPECS = {
    requireSignedIn: ['after-sign-in'],
    redirectSignedIn: ['sign-in', 'sign-up', 'auth-session'],
    captureInviteToken: ['accept-invite'],
    captureTeamInviteToken: ['team-join'],
    captureVerificationToken: ['verify-email'],
    captureResetToken: ['password-reset'],
    redirectLeagues: ['find-a-program'],
  };

  it('reads every path of the route table, nested ones with their parents', () => {
    const paths = routes.map((route) => route.path);
    for (const path of [
      '',
      'leagues',
      'programs',
      'sign-in',
      'sign-up',
      'invites/accept',
      'invites/accept/',
      'teams/join',
      'teams/join/',
      'app',
      'app/',
      'app/organizations/new',
      'app/organizations/:orgSlug/leagues/:leagueSlug',
      'app/organizations/:slug',
      'app/organizations/:slug/',
      'app/organizations/:slug/locations',
      'app/organizations/:slug/leagues',
      'app/organizations/:slug/staff',
      'app/organizations/:slug/details',
      'app/**',
      '**',
    ]) {
      assert.ok(paths.includes(path), path);
    }
    assert.equal(new Set(paths).size, paths.length, 'two routes have the same full path');
  });

  it('maps every path to a spec, and lists no path the file lacks', () => {
    const paths = routes.map((route) => route.path);
    for (const path of paths) {
      assert.ok(
        ROUTE_SPECS[path]?.length > 0,
        `${JSON.stringify(path)} has no spec in ROUTE_SPECS`,
      );
    }
    for (const path of Object.keys(ROUTE_SPECS)) {
      assert.ok(paths.includes(path), `${JSON.stringify(path)} is not in the route table`);
    }
  });

  it('maps a path with canActivate to a spec that exercises its guard', () => {
    const guarded = routes.filter((route) => route.guards.length > 0);
    assert.ok(guarded.length >= 6, guarded.map((route) => route.path).join(', '));
    for (const route of guarded) {
      for (const guard of route.guards) {
        const specs = GUARD_SPECS[guard];
        assert.ok(specs, `${guard} on ${route.path} has no guard spec`);
        assert.ok(
          specs.some((name) => ROUTE_SPECS[route.path].includes(name)),
          `${JSON.stringify(route.path)} lists no spec for ${guard}`,
        );
      }
    }
  });

  it('maps sign-in and sign-up each to its own spec and the session spec', () => {
    for (const path of ['sign-in', 'sign-up']) {
      for (const name of [path, 'auth-session']) {
        assert.ok(ROUTE_SPECS[path].includes(name), `${path}: ${name}`);
      }
    }
  });

  it('maps the bare organizations paths to the not-found spec, and each public organization page to the preload spec', () => {
    for (const path of ['organizations', 'organizations/']) {
      assert.deepEqual(ROUTE_SPECS[path], ['not-found'], path);
    }
    const pages = routes.filter(
      (route) => route.component && route.path.startsWith('organizations/:orgSlug'),
    );
    assert.equal(pages.length, 7);
    for (const route of pages) {
      assert.ok(ROUTE_SPECS[route.path].includes('organization-route-preload'), route.path);
    }
  });

  it('maps every path behind requireSignedIn to the after-sign-in spec, and invites/accept to the accept-invite spec', () => {
    const signedIn = routes.filter((route) => route.guards.includes('requireSignedIn'));
    assert.ok(signedIn.length >= 3, signedIn.map((route) => route.path).join(', '));
    for (const route of signedIn) {
      assert.ok(ROUTE_SPECS[route.path].includes('after-sign-in'), route.path);
    }
    assert.ok(ROUTE_SPECS['invites/accept/'].includes('accept-invite'));
  });

  it('names only specs that exist', () => {
    for (const [path, names] of Object.entries(ROUTE_SPECS)) {
      for (const name of names) assert.ok(specNames.includes(specFile(name)), `${path}: ${name}`);
    }
  });

  describe('readRouteTable', () => {
    const table = readRouteTable(repoRoot);

    it('gives the same full paths as the test reader, for the routes that load a component', () => {
      const expected = [
        ...new Set(routes.filter((route) => route.component).map((route) => route.path)),
      ].sort();
      assert.ok(expected.length >= 20, expected.join(', '));
      assert.deepEqual(ownPaths(table), expected);
    });

    it('maps each page file to the path of its route', () => {
      assert.deepEqual(table.get('src/app/account/account-page.ts'), ['app/']);
      assert.deepEqual(table.get('src/app/sign-in/sign-in-page.ts'), ['sign-in']);
      assert.deepEqual(table.get('src/app/invites/accept-invite-page.ts'), ['invites/accept/']);
      assert.deepEqual(table.get('src/app/organizations/organization-page.ts'), [
        'organizations/:orgSlug',
        'organizations/:orgSlug/sports/:sport',
      ]);
    });

    it('maps a layout route file to its own path and to each child path', () => {
      const adminPaths = table.get('src/app/organizations/admin/admin-area.ts');
      const adminRoutes = routes
        .filter((route) => route.path.startsWith('app/organizations/:slug'))
        .map((route) => route.path)
        .sort();
      assert.ok(adminRoutes.includes('app/organizations/:slug/staff'));
      assert.deepEqual([...adminPaths].sort(), adminRoutes);
    });

    it('lists no route table file, which has no route of its own', () => {
      for (const file of ROUTE_TABLE_FILES) assert.ok(!table.has(file), file);
    });

    it('gives each path a ROUTE_SPECS entry', () => {
      for (const path of ownPaths(table)) assert.ok(ROUTE_SPECS[path], path);
    });

    it('throws naming the file when the route table is missing', () => {
      withRepo({}, (root) => {
        assert.throws(() => readRouteTable(root), /src\/app\/app\.routes\.ts/);
      });
    });

    it('throws naming the export when a file lacks it', () => {
      withRepo({ 'src/app/app.routes.ts': 'export const other = 1;\n' }, (root) => {
        assert.throws(() => readRouteTable(root), /routes/);
      });
    });

    it('throws naming the file that loadChildren cannot read', () => {
      withRepo(
        {
          'src/app/app.routes.ts': `export const routes: Routes = [
  { path: 'x', loadChildren: () => import('./missing').then((m) => m.xRoutes) },
];\n`,
        },
        (root) => {
          assert.throws(() => readRouteTable(root), /missing/);
        },
      );
    });

    it('throws for a route object it cannot read', () => {
      withRepo(
        { 'src/app/app.routes.ts': 'export const routes: Routes = [{ path: 1 }, ];\n' },
        (root) => {
          assert.throws(() => readRouteTable(root), /path/);
        },
      );
    });

    it('ignores comments and strings that look like routes', () => {
      withRepo(
        {
          'src/app/a.ts': 'export const a = 1;\n',
          'src/app/app.routes.ts': `export const routes: Routes = [
  // { path: 'commented', loadComponent: () => import('./nope').then((m) => m.N) },
  {
    path: 'a', /* path: 'inline' */
    title: 'https://example.test, { path: "x" }',
    loadComponent: () => import('./a').then((m) => m.A),
  },
];\n`,
        },
        (root) => {
          assert.deepEqual([...readRouteTable(root)], [['src/app/a.ts', ['a']]]);
        },
      );
    });

    it('joins the paths of a loadChildren file under its parent, and an empty child ends in a slash', () => {
      withRepo(
        {
          'src/app/p.ts': 'export const p = 1;\n',
          'src/app/layout.ts': 'export const layout = 1;\n',
          'src/app/k.ts': 'export const k = 1;\n',
          'src/app/app.routes.ts': `export const routes: Routes = [
  { path: 'outer', loadChildren: () => import('./inner').then((m) => m.innerRoutes) },
];\n`,
          'src/app/inner.ts': `export const innerRoutes: Routes = [
  { path: '', loadComponent: () => import('./p').then((m) => m.P) },
  {
    path: 'l',
    loadComponent: () => import('./layout').then((m) => m.Layout),
    children: [{ path: 'k', loadComponent: () => import('./k').then((m) => m.K) }],
  },
];\n`,
        },
        (root) => {
          const result = readRouteTable(root);
          assert.deepEqual(result.get('src/app/p.ts'), ['outer/']);
          assert.deepEqual(result.get('src/app/layout.ts'), ['outer/l', 'outer/l/k']);
          assert.deepEqual(result.get('src/app/k.ts'), ['outer/l/k']);
        },
      );
    });
  });

  describe('routeSpecsFor', () => {
    const graph = buildImportGraph(repoRoot);
    const names = (file) =>
      routeSpecsFor(file, { root: repoRoot, graph })
        .map((spec) => spec.replace(/^e2e\/|\.spec\.ts$/g, ''))
        .sort();

    it('gives the specs of every route that shows the file, through the files that import it', () => {
      assert.deepEqual(names('src/app/organizations/organization-overview.ts'), [
        'organization-filters',
        'organization-page',
        'organization-page-manage',
        'organization-route-preload',
        'sport-view',
      ]);
    });

    it('gives a spec path, once', () => {
      const specs = routeSpecsFor('src/app/organizations/organization-overview.ts', {
        root: repoRoot,
        graph,
      });
      assert.equal(new Set(specs).size, specs.length);
      for (const spec of specs) assert.ok(specNames.includes(spec), spec);
    });

    it('gives a page its own route, and the routes of its layout for a file the layout imports', () => {
      assert.deepEqual(names('src/app/sign-in/sign-in-page.ts'), [
        'after-sign-in',
        'auth-session',
        'sign-in',
      ]);
      const area = names('src/app/organizations/admin/admin-area.ts');
      for (const name of ['organization-admin', 'organization-staff', 'organization-leagues']) {
        assert.ok(area.includes(name), name);
      }
    });

    it('gives a route table file nothing, as no route shows it', () => {
      assert.deepEqual(names('src/app/app.routes.app.ts'), []);
    });

    it('gives nothing for a file no route page imports', () => {
      withRepo(
        {
          'src/app/lonely.ts': 'export const lonely = 1;\n',
          'src/app/app.routes.ts': `export const routes: Routes = [
  { path: 'a', loadComponent: () => import('./a').then((m) => m.A) },
];\n`,
          'src/app/a.ts': 'export const a = 1;\n',
        },
        (root) => {
          const small = buildImportGraph(root);
          assert.deepEqual(routeSpecsFor('src/app/lonely.ts', { root, graph: small }), []);
        },
      );
    });

    it('walks importers that form a cycle', () => {
      withRepo(
        {
          'src/app/app.routes.ts': `export const routes: Routes = [
  { path: 'sign-in', loadComponent: () => import('./page').then((m) => m.P) },
];\n`,
          'src/app/page.ts': "import { b } from './b';\nexport const page = b;\n",
          'src/app/b.ts': "import { c } from './c';\nexport const b = c;\n",
          'src/app/c.ts': "import { b } from './b';\nexport const c = b;\n",
        },
        (root) => {
          const cyclic = buildImportGraph(root);
          assert.deepEqual(routeSpecsFor('src/app/c.ts', { root, graph: cyclic }).sort(), [
            'e2e/after-sign-in.spec.ts',
            'e2e/auth-session.spec.ts',
            'e2e/sign-in.spec.ts',
          ]);
        },
      );
    });

    it('gives nothing for a route path that ROUTE_SPECS does not list', () => {
      withRepo(
        {
          'src/app/app.routes.ts': `export const routes: Routes = [
  { path: 'unlisted', loadComponent: () => import('./page').then((m) => m.P) },
];\n`,
          'src/app/page.ts': 'export const page = 1;\n',
        },
        (root) => {
          assert.deepEqual(
            routeSpecsFor('src/app/page.ts', { root, graph: buildImportGraph(root) }),
            [],
          );
        },
      );
    });

    it('throws the reason when the route table cannot be read', () => {
      withRepo({ 'src/app/page.ts': 'export const page = 1;\n' }, (root) => {
        assert.throws(
          () => routeSpecsFor('src/app/page.ts', { root, graph: buildImportGraph(root) }),
          /app\.routes\.ts/,
        );
      });
    });
  });

  for (const file of CLIENT_ROUTE_FILES) {
    it(`runs every spec in ROUTE_SPECS, navigation-focus, and not-found for ${file}, not the full suite`, () => {
      const specs = specsFor([file]);
      assert.ok(!specs.includes(FULL));
      for (const name of [...Object.values(ROUTE_SPECS).flat(), 'navigation-focus', 'not-found']) {
        assert.ok(specs.includes(specFile(name)), name);
      }
    });
  }

  it('runs the route table specs, cache-key, and every spec that imports a raw HTTP helper for the server route table', () => {
    const specs = specsFor(['src/app/app.routes.server.ts']);
    assert.ok(!specs.includes(FULL));
    for (const spec of specsFor(['src/app/app.routes.ts'])) assert.ok(specs.includes(spec), spec);
    assert.ok(specs.includes(specFile('cache-key')));
    const importsRaw = specNames.filter((file) =>
      /from '[^']*support\/raw-(?:html|get|http)'/.test(read(file)),
    );
    assert.ok(importsRaw.length >= 10, importsRaw.join(', '));
    for (const file of importsRaw) assert.ok(specs.includes(file), file);
  });

  it('does not take the route table as an importer, so a file only it imports runs the full suite', () => {
    withRepo(
      {
        'src/app/app.routes.ts': "import { guard } from './core/new-guard';\n",
        'src/app/core/new-guard.ts': 'export const guard = 1;\n',
        'src/app/invites/page.ts': 'export {};\n',
      },
      (root) => {
        assert.deepEqual(specsFor(['src/app/core/new-guard.ts'], root), [FULL]);
      },
    );
  });

  it('still runs the full suite for the target of a dynamic import in the route table', () => {
    withRepo(
      {
        'src/app/app.routes.ts': "export const r = () => import('./pages/lazy');\n",
        'src/app/pages/lazy.ts': 'export const a = 1;\n',
      },
      (root) => {
        assert.deepEqual(specsFor(['src/app/pages/lazy.ts'], root), [FULL]);
      },
    );
  });
});

describe('the offline saved query list', () => {
  const file = 'src/app/core/data/convex/offline-saved-queries.ts';
  const groups = [...read(file).matchAll(/^const (\w+_PAGE_QUERIES)\b/gm)].map((match) => match[1]);

  it('reads the page groups of the list', () => {
    assert.ok(groups.length >= 4, groups.join(', '));
  });

  it('maps every page group to a spec, and lists no group the file lacks', () => {
    for (const group of groups) {
      assert.ok(
        OFFLINE_QUERY_GROUP_SPECS[group]?.length > 0,
        `${group} has no spec in OFFLINE_QUERY_GROUP_SPECS`,
      );
    }
    assert.deepEqual(Object.keys(OFFLINE_QUERY_GROUP_SPECS).sort(), [...groups].sort());
  });

  it('runs the offline, PWA, and cache-key specs, and the spec of every group, not the full suite', () => {
    const specs = specsFor([file]);
    assert.ok(!specs.includes(FULL));
    for (const name of [
      'offline',
      'offline-note-height',
      'league-page-offline',
      'pwa',
      'cache-key',
      'organization-page',
      'sport-view',
      'league-page',
      'season-page',
      'find-a-program',
      ...Object.values(OFFLINE_QUERY_GROUP_SPECS).flat(),
    ]) {
      assert.ok(specs.includes(specFile(name)), name);
    }
  });

  it('names only specs that exist', () => {
    for (const [group, names] of Object.entries(OFFLINE_QUERY_GROUP_SPECS)) {
      for (const name of names) assert.ok(specNames.includes(specFile(name)), `${group}: ${name}`);
    }
  });
});

describe('Markdown under src/', () => {
  it('runs only the always set, because no build input is Markdown', () => {
    assert.deepEqual(specsFor(['src/app/core/data/convex/README.md']), withAlways());
    assert.deepEqual(specsFor(['src/README.md']), withAlways());
  });
});

describe('the auth email status service and the support contact', () => {
  const FILES = ['src/app/core/auth/sending-status.ts', 'src/app/core/auth/support-email.ts'];

  it('select the verification and sign-up specs of the pages that import them, and keep now-at-deadlines out of the full suite', () => {
    for (const file of FILES) {
      const specs = specsFor([file]);
      assert.ok(!specs.includes(FULL), file);
      assert.ok(specs.includes(specFile('verify-email')), file);
      assert.ok(specs.includes(specFile('sign-up')), file);
    }
    assert.ok(!specsFor(['src/app/core/now-at-deadlines.ts']).includes(FULL));
  });

  it('select the specs of a file that imports them', () => {
    for (const file of FILES) {
      const name = file.slice('src/app/core/auth/'.length, -'.ts'.length);
      withRepo(
        {
          [file]: 'export const value = 1;\n',
          'src/app/core/later-choice.ts': `import { value } from './auth/${name}';\n`,
        },
        (root) => {
          const specs = specsFor([file], root);
          assert.deepEqual(specs, specsFor(['src/app/core/later-choice.ts'], root), file);
          assert.ok(specs.includes(specFile('league-management')), file);
        },
      );
    }
  });
});

describe('the files under src/app that run the full suite', () => {
  const MAIN_SERVER = 'reaches src/main.server.ts, which no file imports';
  const SHEET = 'reaches shell-sheet.ts, which a dynamic import() loads';
  const SRC_FULL = {
    'src/app/app.config.server.ts': MAIN_SERVER,
    'src/app/app.config.ts': MAIN_SERVER,
    'src/app/app.ts': MAIN_SERVER,
    'src/app/core/auth/auth-client.ts': MAIN_SERVER,
    'src/app/core/auth/auth.service.ts': MAIN_SERVER,
    'src/app/core/auth/google-auth.ts': MAIN_SERVER,
    'src/app/core/auth/guards.ts':
      'imported only by app.routes.ts, and its redirects reach every signed-in and sign-in path',
    'src/app/core/auth/make-auth-client.ts': 'loaded with a dynamic import()',
    'src/app/core/auth/one-time-token.ts': MAIN_SERVER,
    'src/app/core/auth/password-auth.ts': MAIN_SERVER,
    'src/app/core/auth/return-to.ts': 'imported only by guards.ts',
    'src/app/core/changes-in-flight.ts': MAIN_SERVER,
    'src/app/core/data/convex/api.ts': MAIN_SERVER,
    'src/app/core/data/convex/client-token.ts': MAIN_SERVER,
    'src/app/core/data/convex/connection.ts': MAIN_SERVER,
    'src/app/core/data/convex/convex-client.ts': MAIN_SERVER,
    'src/app/core/data/convex/convex-url.ts': MAIN_SERVER,
    'src/app/core/data/convex/errors.ts': MAIN_SERVER,
    'src/app/core/data/convex/function-name.ts': MAIN_SERVER,
    'src/app/core/data/convex/index.ts': MAIN_SERVER,
    'src/app/core/data/convex/inject-call.ts': MAIN_SERVER,
    'src/app/core/data/convex/inject-query.ts': MAIN_SERVER,
    'src/app/core/data/convex/matches-validator.ts': MAIN_SERVER,
    'src/app/core/data/convex/offline-title.ts': MAIN_SERVER,
    'src/app/core/data/convex/saved-copies.ts': MAIN_SERVER,
    'src/app/core/data/convex/server-query-loader.ts': MAIN_SERVER,
    'src/app/core/data/convex/transfer.ts': MAIN_SERVER,
    'src/app/core/focus-main.ts': MAIN_SERVER,
    'src/app/core/navigation-failure.ts': MAIN_SERVER,
    'src/app/core/page-title.ts': MAIN_SERVER,
    'src/app/core/service-worker/app-updates.ts': MAIN_SERVER,
    'src/app/core/service-worker/page-safety.ts': MAIN_SERVER,
    'src/app/core/service-worker/reload-guard.ts': MAIN_SERVER,
    'src/app/core/service-worker/service-worker-build.ts': MAIN_SERVER,
    'src/app/core/url-serializer.ts': MAIN_SERVER,
    'src/app/shell/follow-link.ts': SHEET,
    'src/app/shell/sheet-links.ts': SHEET,
    'src/app/shell/update-prompt-provider.ts': MAIN_SERVER,
    'src/app/shell/update-prompt.ts': MAIN_SERVER,
    'src/app/ui/button/hlm-button.token.ts': SHEET,
    'src/app/ui/button/hlm-button.ts': SHEET,
    'src/app/ui/button/index.ts': SHEET,
    'src/app/ui/card/card-classes.ts': MAIN_SERVER,
    'src/app/ui/sheet/hlm-sheet-close.ts': SHEET,
    'src/app/ui/sheet/hlm-sheet-content.ts': SHEET,
    'src/app/ui/sheet/hlm-sheet-description.ts': SHEET,
    'src/app/ui/sheet/hlm-sheet-footer.ts': SHEET,
    'src/app/ui/sheet/hlm-sheet-header.ts': SHEET,
    'src/app/ui/sheet/hlm-sheet-overlay.ts': SHEET,
    'src/app/ui/sheet/hlm-sheet-portal.ts': SHEET,
    'src/app/ui/sheet/hlm-sheet-title.ts': SHEET,
    'src/app/ui/sheet/hlm-sheet-trigger.ts': SHEET,
    'src/app/ui/sheet/hlm-sheet.ts': SHEET,
    'src/app/ui/sheet/index.ts': SHEET,
    'src/app/ui/utils/hlm.ts': SHEET,
    'src/app/ui/utils/index.ts': SHEET,
    'src/app/ui/utils/provide-spartan-overlay.ts': SHEET,
  };

  it('lists the files whose outcome is the full suite, each with a reason', () => {
    const full = appSources.filter((file) => specsFor([file]).includes(FULL));
    assert.deepEqual(full, Object.keys(SRC_FULL).sort());
    for (const [file, reason] of Object.entries(SRC_FULL)) assert.ok(reason.length > 0, file);
  });

  it('keeps the button, the sheet parts, and the helpers the phone sheet imports in the full suite', () => {
    for (const file of [
      'src/app/ui/button/hlm-button.ts',
      'src/app/ui/button/index.ts',
      'src/app/ui/sheet/hlm-sheet.ts',
      'src/app/ui/utils/hlm.ts',
      'src/app/shell/follow-link.ts',
      'src/app/shell/sheet-links.ts',
    ]) {
      assert.deepEqual(specsFor([file]), [FULL], file);
    }
  });

  it('keeps a file with a rule of its own in the full suite when only the phone sheet imports it', () => {
    withRepo(
      {
        'src/app/shell/shell-sidebar.ts': 'export const sidebar = 1;\n',
        'src/app/shell/shell-sheet.ts': "import { sidebar } from './shell-sidebar';\n",
      },
      (root) => {
        assert.deepEqual(specsFor(['src/app/shell/shell-sidebar.ts'], root), [FULL]);
      },
    );
  });

  it('maps the phone sheet itself to the shell specs', () => {
    const specs = specsFor(['src/app/shell/shell-sheet.ts']);
    assert.ok(!specs.includes(FULL));
    for (const spec of ['e2e/app-shell.spec.ts', 'e2e/shell-sheet.spec.ts']) {
      assert.ok(specs.includes(spec), spec);
    }
  });

  it('lists only files that exist', () => {
    for (const file of Object.keys(SRC_FULL)) assert.ok(appSources.includes(file), file);
  });

  it('runs the full suite for the app config, the focus handler, the URL serializer, the guards, the styles, the page, and the entry point', () => {
    for (const file of [
      'src/app/app.config.ts',
      'src/app/core/focus-main.ts',
      'src/app/core/url-serializer.ts',
      'src/app/core/auth/guards.ts',
      'src/index.html',
      'src/main.ts',
      ...filesUnder('src/styles').filter((path) => path.endsWith('.css')),
    ]) {
      assert.deepEqual(specsFor([file]), [FULL], file);
    }
  });

  it('keeps the guards in the full suite when the only importer is a file with a rule', () => {
    withRepo(
      {
        'src/app/core/auth/guards.ts': 'export const guard = 1;\n',
        'src/app/invites/page.ts': "import { guard } from '../core/auth/guards';\n",
      },
      (root) => {
        assert.deepEqual(specsFor(['src/app/core/auth/guards.ts'], root), [FULL]);
      },
    );
  });

  it('keeps the guards in the full suite even when a file with a rule imports them', () => {
    withRepo(
      {
        'src/app/core/auth/guards.ts': 'export const guard = 1;\n',
        'src/app/invites/page.ts': "import { guard } from '../core/auth/guards';\n",
        'src/app/core/auth/return-to.ts': "import { guard } from './guards';\n",
      },
      (root) => {
        assert.deepEqual(specsFor(['src/app/core/auth/guards.ts'], root), [FULL]);
        assert.deepEqual(specsFor(['src/app/core/auth/return-to.ts'], root), [FULL]);
      },
    );
  });
});

describe('earlier pull requests', () => {
  const league = findLeagueManagementPageSpecs(repoRoot);

  const LEAGUE_FORM_PR_FILES = [
    'design/mockups/125-126-seasons.html',
    'design/mockups/300-public-site-league-form.html',
    'design/mockups/66-69-organization-leagues.html',
    'docs/glossary.md',
    'e2e/organization-leagues-mockup.spec.ts',
    'e2e/organization-leagues.spec.ts',
    'src/app/organizations/admin/admin-leagues.spec.ts',
    'src/app/organizations/admin/league-create-form.ts',
    'src/app/organizations/league/league-details-form.spec.ts',
    'src/app/organizations/league/league-details-form.ts',
    'src/app/organizations/league/league-management.ts',
    'src/app/organizations/league/league-page.spec.ts',
    'src/app/organizations/league/season-create-form.spec.ts',
    'src/app/organizations/league/season-create-form.ts',
  ];
  const ROUTES_PR_FILES = [
    'convex/organizations.test.ts',
    'convex/organizations.ts',
    'docs/glossary.md',
    'e2e/cache-key.spec.ts',
    'e2e/league-page.spec.ts',
    'e2e/organization-page.spec.ts',
    'e2e/sport-view.spec.ts',
    'scripts/e2e-affected.mjs',
    'scripts/e2e-affected.test.mjs',
    'src/app/app.routes.server.spec.ts',
    'src/app/app.routes.server.ts',
    'src/app/app.routes.ts',
    'src/app/organizations/organization-overview.ts',
    'src/app/organizations/organization-page.server.spec.ts',
    'src/app/organizations/organization-page.spec.ts',
    'src/app/organizations/organization-page.ts',
    'src/app/organizations/organization-path.spec.ts',
    'src/app/organizations/organization-path.ts',
    'src/app/organizations/organization-skeleton.ts',
    'src/app/organizations/organization-sport-view-offline.spec.ts',
    'src/app/organizations/organization-sport-view.spec.ts',
    'src/app/organizations/public-league/public-league-content.ts',
    'src/app/organizations/public-league/public-league-page.spec.ts',
    'src/app/organizations/sport-chips.spec.ts',
    'src/app/organizations/sport-chips.ts',
    'src/app/organizations/testing/pages.ts',
  ];
  const FORM_ERRORS_PR_FILES = [
    'e2e/create-organization.spec.ts',
    'e2e/sign-up.spec.ts',
    'e2e/validate-on-blur.spec.ts',
    'scripts/e2e-affected.mjs',
    'scripts/e2e-affected.test.mjs',
    'src/app/core/forms/shown-errors.spec.ts',
    'src/app/core/forms/shown-errors.ts',
    'src/app/organizations/admin/add-location-form.ts',
    'src/app/organizations/admin/admin-leagues.spec.ts',
    'src/app/organizations/admin/admin-locations.spec.ts',
    'src/app/organizations/admin/admin-staff.spec.ts',
    'src/app/organizations/admin/invite-form.ts',
    'src/app/organizations/admin/league-create-form.ts',
    'src/app/organizations/admin/league-form.ts',
    'src/app/organizations/admin/location-edit-form.ts',
    'src/app/organizations/admin/location-fields.ts',
    'src/app/organizations/admin/location-form.ts',
    'src/app/organizations/admin/staff-invite-panel.ts',
    'src/app/organizations/create-organization-page.spec.ts',
    'src/app/organizations/create-organization-page.ts',
    'src/app/organizations/league/season-create-form.spec.ts',
    'src/app/organizations/league/season-create-form.ts',
    'src/app/organizations/league/season-form.ts',
    'src/app/sign-in/sign-in-page.spec.ts',
    'src/app/sign-in/sign-in-page.ts',
    'src/app/sign-up/sign-up-page.spec.ts',
    'src/app/sign-up/sign-up-page.ts',
  ];

  const routeSet = [...Object.values(ROUTE_SPECS).flat(), 'navigation-focus', 'not-found'].map(
    specFile,
  );

  it('runs the league management specs for the league form change', () => {
    const specs = specsFor(LEAGUE_FORM_PR_FILES);
    assert.ok(!specs.includes(FULL));
    for (const spec of league) assert.ok(specs.includes(spec), spec);
  });

  it('runs the route table specs for the change that added the sport route', () => {
    const specs = specsFor(ROUTES_PR_FILES);
    assert.ok(!specs.includes(FULL));
    for (const spec of routeSet) assert.ok(specs.includes(spec), spec);
  });

  it('runs the league management specs for the form errors change', () => {
    const specs = specsFor(FORM_ERRORS_PR_FILES);
    assert.ok(!specs.includes(FULL));
    for (const spec of league) assert.ok(specs.includes(spec), spec);
  });
});

describe('selectSpecs with narrow', () => {
  const narrow = (files, root = repoRoot, extra = {}) => {
    const selection = selectSpecs(files, {
      ...pr,
      root,
      sessionSpecs,
      warn: () => {},
      narrow: true,
      ...extra,
    });
    return selection.scope === 'full' ? [FULL] : selection.specs;
  };

  it('gives a rule its own specs and no session spec', () => {
    assert.deepEqual(
      narrow(['src/app/shell/shell.ts']),
      withAlways(specFile('app-shell'), specFile('shell-sheet')),
    );
    assert.ok(specsFor(['src/app/shell/shell.ts']).length > 2 + ALWAYS.length);
  });

  it('does not need the session specs, so a session-only rule gives nothing and not the full suite', () => {
    assert.deepEqual(
      narrow(['src/app/sign-in/sign-in-page.ts'], repoRoot, { sessionSpecs: undefined }),
      withAlways(),
    );
  });

  it('adds no importer spec, which the default adds', () => {
    withRepo(
      {
        'src/app/find/helper.ts': 'export const helper = 1;\n',
        'src/app/organizations/organization-page.ts':
          "import { helper } from '../find/helper';\nexport const page = helper;\n",
      },
      (root) => {
        const own = withAlways(
          ...['find-a-program', 'find-organizations', 'cache-key'].map(specFile),
        );
        assert.deepEqual(narrow(['src/app/find/helper.ts'], root), own);
        const whole = specsFor(['src/app/find/helper.ts'], root);
        assert.ok(whole.includes(specFile('organization-page')));
      },
    );
  });

  it('gives a file with no rule the specs of the rules of its nearest importers, without their importers', () => {
    withRepo(
      {
        'src/app/core/new-helper.ts': 'export const helper = 1;\n',
        'src/app/find/find-page.ts':
          "import { helper } from '../core/new-helper';\nexport const page = helper;\n",
        'src/app/organizations/organization-page.ts':
          "import { page } from '../find/find-page';\nexport const org = page;\n",
      },
      (root) => {
        assert.deepEqual(
          narrow(['src/app/core/new-helper.ts'], root),
          withAlways(...['find-a-program', 'find-organizations', 'cache-key'].map(specFile)),
        );
        assert.ok(
          specsFor(['src/app/core/new-helper.ts'], root).includes(specFile('organization-page')),
        );
      },
    );
  });

  it('keeps the derive specs of a rule that has only derive specs', () => {
    withRepo(
      {
        'src/app/organizations/league/lm.ts': 'export const lm = 1;\n',
        'src/app/organizations/organization-page.ts':
          "import { lm } from './league/lm';\nexport const page = lm;\n",
        'e2e/harness/placeholder.txt': '',
        'e2e/lm.spec.ts': 'const path =`/app/organizations/${slug}/leagues/${league}`;\n',
      },
      (root) => {
        assert.deepEqual(
          narrow(['src/app/organizations/league/lm.ts'], root),
          withAlways('e2e/lm.spec.ts'),
        );
      },
    );
  });

  it('still gives the full suite for a full-suite rule', () => {
    assert.deepEqual(narrow(['src/app/core/auth/guards.ts']), [FULL]);
  });

  it('leaves the default selection unchanged when narrow is false', () => {
    const files = ['src/app/shell/shell.ts', 'src/app/organizations/admin/admin-area.ts'];
    assert.deepEqual(
      selectSpecs(files, { ...pr, root: repoRoot, sessionSpecs, warn: () => {}, narrow: false }),
      selectSpecs(files, { ...pr, root: repoRoot, sessionSpecs, warn: () => {} }),
    );
  });
});
