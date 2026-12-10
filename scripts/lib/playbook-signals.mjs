import { detectPacks, loadPacks, matchesAny } from "./flow-check-packs.mjs";

// Playbook files are the same in every project, so patterns need no pack.
const PATTERN_GLOBS = [".agent/rules/**", "playbook/**", "docs/adr/**"];

function dependencyGlobs(pack) {
  return [...pack.files.manifests, ...pack.files.lockfiles];
}

function infrastructureGlobs(pack) {
  const delivery = (pack.review?.highRisk ?? []).filter((entry) => entry.id === "delivery");
  return [
    ...pack.files.migrations,
    ...(pack.adr?.schema ?? []),
    ...(pack.adr?.config ?? []),
    ...delivery.flatMap((entry) => entry.globs),
  ];
}

/**
 * Classifies the files a merged pull request brought into the playbook
 * categories. Dependencies and infrastructure come from the packs that know
 * the project at `root`; without one they are reported as uncovered.
 */
export function playbookSignals(root, files) {
  const packs = detectPacks(loadPacks(), root);
  const dependencies = packs.flatMap(dependencyGlobs);
  const infrastructure = packs.flatMap(infrastructureGlobs);
  const signals = {
    dependencies: files.filter((file) => matchesAny(dependencies, file)),
    infrastructure: files.filter((file) => matchesAny(infrastructure, file)),
    patterns: files.filter((file) => matchesAny(PATTERN_GLOBS, file)),
  };
  const found = Object.values(signals).some((list) => list.length > 0);
  return {
    status: found ? "SUGGEST" : "NO_SIGNAL",
    command: "/flow-playbook-sync",
    signals,
    uncovered: packs.length ? [] : ["dependencies", "infrastructure"],
  };
}
