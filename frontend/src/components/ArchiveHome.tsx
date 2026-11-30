import type { Component } from 'solid-js';
import './ArchiveHome.css';

const ArchiveHome: Component = () => (
  <article class="archive-home">
    <h1>So long, nightly runs.</h1>
    <p class="archive-intro">
      You can still poke around the CPython JIT benchmark charts and raw
      results.
    </p>
    <p class="archive-note">
      Thanks to everyone who shared feedback, or just stopped by to see if the
      JIT went brrr.&nbsp;❤️
    </p>
    <div class="archive-actions">
      <a class="archive-primary" href="/benchmarks?range=all">
        Explore past benchmarks <span aria-hidden="true">→</span>
      </a>
      <a href="https://github.com/savannahostrowski/pyperf_bench/tree/main/results">
        Raw data on GitHub <span aria-hidden="true">↗</span>
      </a>
    </div>
  </article>
);

export default ArchiveHome;
