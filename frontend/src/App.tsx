import {
  Navigate,
  Route,
  Router,
  type RouteSectionProps,
  useLocation,
  useMatch,
  useNavigate,
  useParams,
} from '@solidjs/router';
import {
  type Component,
  createEffect,
  createResource,
  createSignal,
  Show,
} from 'solid-js';
import {
  fetchAvailableDates,
  fetchHistoricalByDate,
  fetchHistoricalSummary,
} from './api';
import About from './components/About';
import ArchiveHome from './components/ArchiveHome';
import DetailView from './components/DetailView';
import ErrorState from './components/ErrorState';
import Header from './components/Header';
import LoadingSpinner from './components/LoadingSpinner';
import PerformanceChart from './components/PerformanceChart';
import { ThemeProvider } from './ThemeContext';
import type { BenchmarkRun, DateRange, GoalLines } from './types';
import { isValidGoalValue } from './types';
import './App.css';

const GOAL_LINES_STORAGE_KEY = 'goalLines';
const SHOW_EVENTS_STORAGE_KEY = 'showEvents';

function getInitialShowEvents(params: URLSearchParams): boolean {
  // URL param wins over localStorage so shared links reflect the toggle.
  if (params.has('changes')) return params.get('changes') === '1';
  try {
    return globalThis.localStorage.getItem(SHOW_EVENTS_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

/** Parse goal lines from a comma-separated string */
function parseGoalLinesFromString(goals: string): GoalLines {
  // Handle explicit "none" value
  if (goals === 'none') {
    return { show5: false, show10: false, custom: null };
  }

  const values = goals.split(',');

  // Parse custom value - any number that's not 5 or 10
  let custom: number | null = null;
  for (const v of values) {
    if (v !== '5' && v !== '10') {
      const num = parseFloat(v);
      if (isValidGoalValue(num)) {
        custom = num;
      }
    }
  }

  return {
    show5: values.includes('5'),
    show10: values.includes('10'),
    custom,
  };
}

/** Get initial goal lines from URL or localStorage */
function getInitialGoalLines(params: URLSearchParams): GoalLines {
  const goals = params.get('goals');
  if (goals) return parseGoalLinesFromString(goals);

  // Fallback to localStorage for persistence across sessions
  try {
    const stored = globalThis.localStorage.getItem(GOAL_LINES_STORAGE_KEY);
    if (stored === 'none') {
      // User explicitly turned off all goals
      return { show5: false, show10: false, custom: null };
    }
    if (stored) return parseGoalLinesFromString(stored);
  } catch {
    // localStorage may be unavailable in private browsing mode
  }

  // Default: show 5% goal line (only for first-time visitors)
  return { show5: true, show10: false, custom: null };
}

/** Serialize goal lines to URL search param value */
function serializeGoalLines(goalLines: GoalLines): string | null {
  const values: string[] = [];
  if (goalLines.show5) values.push('5');
  if (goalLines.show10) values.push('10');
  if (goalLines.custom !== null) values.push(String(goalLines.custom));
  return values.length > 0 ? values.join(',') : null;
}

const DEFAULT_DATE_RANGE: DateRange = 'all';

function getInitialDateRange(params: URLSearchParams): DateRange {
  const v = params.get('range');
  if (v === '7' || v === '30') return Number(v) as DateRange;
  return DEFAULT_DATE_RANGE;
}

const ChartView: Component = () => {
  const navigate = useNavigate();
  const params = new URLSearchParams(useLocation().search);
  const [dateRange, setDateRange] = createSignal<DateRange>(
    getInitialDateRange(params),
  );
  const [historicalData, { refetch }] = createResource(dateRange, (days) =>
    fetchHistoricalSummary(days),
  );

  // Initialize goal lines from URL
  const [goalLines, setGoalLines] = createSignal<GoalLines>(
    getInitialGoalLines(params),
  );

  const [showEvents, setShowEvents] = createSignal<boolean>(
    getInitialShowEvents(params),
  );

  // Sync chart state (date range + goal lines + changes toggle) to URL
  // and localStorage so users can share a link that restores all of them.
  createEffect(() => {
    const goals = serializeGoalLines(goalLines());
    const events = showEvents();
    const range = dateRange();

    const params = new globalThis.URLSearchParams();
    if (range !== DEFAULT_DATE_RANGE) params.set('range', String(range));
    if (goals) params.set('goals', goals);
    if (events) params.set('changes', '1');

    const qs = params.toString();
    navigate(qs ? `/benchmarks?${qs}` : '/benchmarks', {
      replace: true,
      scroll: false,
    });

    try {
      globalThis.localStorage.setItem(GOAL_LINES_STORAGE_KEY, goals || 'none');
      globalThis.localStorage.setItem(
        SHOW_EVENTS_STORAGE_KEY,
        events ? '1' : '0',
      );
    } catch {
      // localStorage may be unavailable in private browsing mode
    }
  });

  // Flatten machines data into a single array
  const allRuns = () => {
    const data = historicalData();
    if (!data?.machines) return [];
    const runs: BenchmarkRun[] = [];
    for (const machineRuns of Object.values(data.machines)) {
      runs.push(...machineRuns);
    }
    return runs;
  };

  const handlePointClick = (dateStr: string) => {
    navigate(`/run/${dateStr}`);
  };

  // Show loading spinner only on initial load, not when switching filters
  const hasData = () => historicalData() !== undefined;

  return (
    <Show
      when={historicalData.error || hasData()}
      fallback={<LoadingSpinner />}
    >
      <Show when={historicalData.error}>
        <ErrorState onRetry={() => refetch()} />
      </Show>
      <Show when={!historicalData.error}>
        <div class="chart-view-wrapper">
          <PerformanceChart
            data={allRuns()}
            onPointClick={handlePointClick}
            dateRange={dateRange()}
            onDateRangeChange={setDateRange}
            goalLines={goalLines()}
            onGoalLinesChange={setGoalLines}
            showEvents={showEvents()}
            onShowEventsChange={setShowEvents}
            isLoading={historicalData.loading}
          />
        </div>
      </Show>
    </Show>
  );
};

const DetailViewRoute: Component = () => {
  const params = useParams();
  // Fetch data only for the specific date from URL
  const [historicalData] = createResource(
    () => params.date,
    (date) => fetchHistoricalByDate(date),
  );
  // Fetch available dates for prev/next navigation
  const [availableDates] = createResource(fetchAvailableDates);

  const prevDate = () => {
    const dates = availableDates();
    const date = params.date;
    if (!dates || !date) return null;
    const idx = dates.indexOf(date);
    return idx > 0 ? dates[idx - 1] : null;
  };

  const nextDate = () => {
    const dates = availableDates();
    const date = params.date;
    if (!dates || !date) return null;
    const idx = dates.indexOf(date);
    return idx >= 0 && idx < dates.length - 1 ? dates[idx + 1] : null;
  };

  // Prefetch adjacent dates in the background so navigation is instant
  createEffect(() => {
    const prev = prevDate();
    const next = nextDate();
    if (prev) fetchHistoricalByDate(prev);
    if (next) fetchHistoricalByDate(next);
  });

  // Flatten machines data into a single array
  const allRuns = () => {
    const data = historicalData();
    if (!data?.machines) return [];
    const runs: BenchmarkRun[] = [];
    for (const machineRuns of Object.values(data.machines)) {
      runs.push(...machineRuns);
    }
    return runs;
  };

  const runsOnDate = () => {
    const data = allRuns();

    // If no runs, return empty
    if (data.length === 0) return [];

    // Group by machine first, then by commit within each machine
    // This matches the chart's per-machine deduplication logic
    const machineLatestCommit = new Map<string, string>();

    // For each machine, find its latest commit based on directory_name
    const byMachine = new Map<string, Map<string, BenchmarkRun[]>>();
    data.forEach((run) => {
      const machine = run.machine || 'unknown';
      if (!byMachine.has(machine)) {
        byMachine.set(machine, new Map());
      }
      const commitMap = byMachine.get(machine)!;
      if (!commitMap.has(run.commit)) {
        commitMap.set(run.commit, []);
      }
      commitMap.get(run.commit)!.push(run);
    });

    // For each machine, find the commit with the latest directory name (actual benchmark run)
    byMachine.forEach((commitMap, machine) => {
      let latestCommit = '';
      let latestDirName = '';

      commitMap.forEach((runs, commit) => {
        const maxDirName = runs.reduce((max, run) => {
          const dirName = run.directory_name || '';
          return dirName > max ? dirName : max;
        }, '');

        if (maxDirName > latestDirName) {
          latestDirName = maxDirName;
          latestCommit = commit;
        }
      });

      machineLatestCommit.set(machine, latestCommit);
    });

    // Now filter to only include runs from each machine's latest commit
    return data.filter((run) => {
      const machine = run.machine || 'unknown';
      const latestCommit = machineLatestCommit.get(machine);
      return run.commit === latestCommit;
    });
  };

  return (
    <Show when={!historicalData.loading} fallback={<LoadingSpinner />}>
      <Show
        when={runsOnDate().length > 0}
        fallback={
          <div class="empty-state">
            <p>No data found for this date.</p>
            <a href="/">← Back to Home</a>
          </div>
        }
      >
        <DetailView
          runs={runsOnDate()}
          prevDate={prevDate()}
          nextDate={nextDate()}
        />
      </Show>
    </Show>
  );
};

const HomeRoute: Component = () => {
  const location = useLocation();
  const chartSearch = () => {
    const params = new URLSearchParams(location.search);
    if (params.has('range') || params.has('goals') || params.has('changes')) {
      return location.search;
    }
  };

  return (
    <Show when={chartSearch()} fallback={<ArchiveHome />} keyed>
      {(search) => <Navigate href={`/benchmarks${search}`} />}
    </Show>
  );
};

const Layout: Component<RouteSectionProps> = (props) => {
  const homeRoute = useMatch(() => '/');
  const previewRoute = useMatch(() => '/archive-preview');
  const benchmarksRoute = useMatch(() => '/benchmarks');
  const runRoute = useMatch(() => '/run/:date');
  const showSiteLayout = () => !homeRoute() && !previewRoute();

  return (
    <>
      <Show when={showSiteLayout()}>
        <a href="#main-content" class="skip-link">
          Skip to main content
        </a>
        <Header />
      </Show>
      <main id="main-content">
        <Show when={benchmarksRoute() || runRoute()}>
          <p class="archive-banner">
            Nightly benchmark runs have ended.{' '}
            <a href="/">About the archive</a>
          </p>
        </Show>
        {props.children}
      </main>
      <Show when={showSiteLayout()}>
        <footer>
          <p>
            <span class="footer-line">
              Made with <span aria-hidden="true">🖤</span> by{' '}
              <a
                href="https://github.com/savannahostrowski"
                target="_blank"
                rel="noopener noreferrer"
              >
                Savannah Ostrowski
              </a>
            </span>
            <span class="footer-separator">{' · '}</span>
            <span class="footer-line">
              Deployed on <span aria-hidden="true">⚡</span>{' '}
              <a
                href="https://fastapicloud.com"
                target="_blank"
                rel="noopener noreferrer"
              >
                FastAPI Cloud
              </a>
            </span>
          </p>
        </footer>
      </Show>
    </>
  );
};

const App: Component = () => {
  return (
    <ThemeProvider>
      <div class="app">
        <Router root={(props) => <Layout {...props} />}>
          <Route path="/" component={HomeRoute} />
          <Route
            path="/archive-preview"
            component={() => <Navigate href="/" />}
          />
          <Route path="/benchmarks" component={ChartView} />
          <Route path="/run/:date" component={DetailViewRoute} />
          <Route path="/about" component={About} />
        </Router>
      </div>
    </ThemeProvider>
  );
};

export default App;
