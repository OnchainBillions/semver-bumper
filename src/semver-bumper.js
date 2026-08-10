#!/usr/bin/env node
/**
 * semver-bumper / src/semver-bumper.js
 * Reads git commit history since the last tag, classifies commits by
 * Conventional Commit type, and computes the correct major/minor/patch bump.
 *
 * Usage:
 *   node src/semver-bumper.js --dry-run
 *   node src/semver-bumper.js --write
 *   node src/semver-bumper.js --write --tag
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { execSync } = require('child_process');

function sh(cmd) {
  try {
    return execSync(cmd, { stdio: ['pipe', 'pipe', 'pipe'] }).toString().trim();
  } catch (e) {
    return '';
  }
}

function lastTag() {
  return sh('git describe --tags --abbrev=0');
}

function commitsSince(tag) {
  const range = tag ? `${tag}..HEAD` : 'HEAD';
  const log = sh(`git log ${range} --pretty=format:%s`);
  return log ? log.split('\n') : [];
}

const HEADER_RE = /^(?<type>[a-z]+)(\((?<scope>[^)]+)\))?(?<breaking>!)?:/;

function classify(commits) {
  let bump = null; // 'major' | 'minor' | 'patch'
  const breakdown = { major: [], minor: [], patch: [], other: [] };

  commits.forEach((msg) => {
    const match = HEADER_RE.exec(msg);
    if (!match) {
      breakdown.other.push(msg);
      return;
    }
    const { type, breaking } = match.groups;
    const isBreaking = !!breaking || /BREAKING CHANGE/.test(msg);

    if (isBreaking) {
      breakdown.major.push(msg);
      bump = 'major';
    } else if (type === 'feat') {
      breakdown.minor.push(msg);
      if (bump !== 'major') bump = 'minor';
    } else if (['fix', 'perf'].includes(type)) {
      breakdown.patch.push(msg);
      if (!bump) bump = 'patch';
    } else {
      breakdown.other.push(msg);
    }
  });

  return { bump, breakdown };
}

function bumpVersion(current, bump) {
  const [maj, min, pat] = current.replace(/^v/, '').split('.').map(Number);
  if (bump === 'major') return `${maj + 1}.0.0`;
  if (bump === 'minor') return `${maj}.${min + 1}.0`;
  if (bump === 'patch') return `${maj}.${min}.${pat + 1}`;
  return `${maj}.${min}.${pat}`;
}

function readCurrentVersion() {
  const pkgPath = path.join(process.cwd(), 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    if (pkg.version) return pkg.version;
  }
  const tag = lastTag();
  return tag ? tag.replace(/^v/, '') : '0.0.0';
}

function writeVersion(newVersion) {
  const pkgPath = path.join(process.cwd(), 'package.json');
  if (fs.existsSync(pkgPath)) {
    const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
    pkg.version = newVersion;
    fs.writeFileSync(pkgPath, JSON.stringify(pkg, null, 2) + '\n');
    console.log(`✓ Updated package.json version to ${newVersion}`);
  } else {
    console.log('⚠ No package.json found — skipping version file write.');
  }
}

function createTag(newVersion) {
  const tagName = `v${newVersion}`;
  try {
    execSync(`git tag -a ${tagName} -m "Release ${tagName}"`, { stdio: 'pipe' });
    console.log(`✓ Created tag ${tagName} (push it with: git push origin ${tagName})`);
  } catch (e) {
    console.error(`⚠ Could not create tag ${tagName}: ${e.message.split('\n')[0]}`);
  }
}

function printHelp() {
  console.log(`semver-bumper — commit-history-aware version bumper

Usage:
  semver-bumper --dry-run          Show what the next version would be, no writes
  semver-bumper --write            Write the new version to package.json
  semver-bumper --write --tag      Also create an annotated git tag for the new version

Rules:
  - Any commit with "!" after type/scope or a "BREAKING CHANGE" footer -> major
  - Any "feat:" commit (non-breaking) -> minor
  - Any "fix:" or "perf:" commit (non-breaking) -> patch
  - Everything else is ignored for bump purposes`);
}

function main() {
  const args = process.argv.slice(2);
  if (args.includes('--help')) {
    printHelp();
    return;
  }

  const tag = lastTag();
  const commits = commitsSince(tag);

  if (commits.length === 0) {
    console.log(tag ? `No commits since ${tag}. Nothing to bump.` : 'No commits found in this repository yet.');
    return;
  }

  const { bump, breakdown } = classify(commits);
  const current = readCurrentVersion();

  console.log(`Current version: ${current}${tag ? ` (last tag: ${tag})` : ''}`);
  console.log(`Commits analyzed: ${commits.length}`);
  console.log(`  major-triggering: ${breakdown.major.length}`);
  console.log(`  minor-triggering: ${breakdown.minor.length}`);
  console.log(`  patch-triggering: ${breakdown.patch.length}`);
  console.log(`  ignored: ${breakdown.other.length}`);

  if (!bump) {
    console.log('\nNo feat/fix/breaking commits found — no version bump needed.');
    return;
  }

  const next = bumpVersion(current, bump);
  console.log(`\nRecommended bump: ${bump.toUpperCase()} (${current} -> ${next})`);

  if (args.includes('--write')) {
    writeVersion(next);
    if (args.includes('--tag')) {
      createTag(next);
    }
  } else {
    console.log('\n(dry run — pass --write to update package.json, --write --tag to also tag)');
  }
}

main();
