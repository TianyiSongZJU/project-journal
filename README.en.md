<p align="center"><img src="src/web/app-icon.png" width="96" alt="Project Journal icon"></p>
<h1 align="center">Project Journal · 项目手记</h1>
<p align="center">Local project notes, time records and work reviews.</p>
<p align="center"><a href="https://github.com/TianyiSongZJU/project-journal/releases/latest">Download</a> · <a href="README.md">中文</a> · <a href="docs/development.md">Build & development</a></p>

![Annual review with project time distribution and daily notes](docs/images/year-review.png)

Project Journal keeps project notes, daily progress, deadlines and time records in one place. You can enter notes and time directly, or use optional foreground activity and file-change clues to recall your work. Check suggested time blocks and their project assignments before adding them to your records.

This desktop app for **macOS and Windows** is maintained by one person and is still in development. The interface is mainly in Chinese. It requires no account and provides no hosted service.

## What it does

- Projects and groups, live Markdown project notes with images and formulas, daily entries, deadlines and completed-project archives.
- A daily timeline for allocating time in 15-minute increments. Other manually entered time is recorded separately.
- Optional foreground activity and folder-change collection. Suggested time blocks include their evidence and device sources.
- Annual and monthly heatmaps, time-of-day review, project/group distributions, and hours/days display in the annual review.
- Weekly journals with a vertical week timeline, titles, independent goals and Markdown notes; autosave and history recovery.
- Local JSON storage organized by project, month and device; history recovery, side-by-side sync-copy comparison and selective merging, and folder relocation.
- Restores the previous view and display preferences. macOS has a menu-bar app and background-only login startup.

**Activity clues do not measure work time.** Suggestions help you recall your day and require review and confirmation before they count toward project time. If evidence from multiple devices points to different projects, you need to decide where the time belongs.

## Screenshots

All screenshots use reproducible, fictional sample data. They contain no real user notes or activity logs and show the desktop content area without the native window title bar.

**Monthly review and daily progress**

![Monthly review](docs/images/month-review.png)

**Time-of-day review**

Compare confirmed time blocks across dates in 15-minute increments.

- Show a fixed span of 7, 14 or 30 days. Changing either date adjusts the other to preserve that span. Arrows and scrolling move the window one day at a time; 今天 (Today) sets the end date to today.
- Use the default 08:00–24:00 axis or switch to a full day. Filter projects individually or by group, enable project colors, and optionally distinguish weekend rows.
- Hover over a row to highlight the day and see the time spent on each project and its share of the total. Click to open daily notes while keeping the full time axis visible. Today has its own marker.
- Compare daily average time in the bottom chart. Each bar represents a 15-minute interval, and the scale adjusts to the highest average. Enable project colors to stack the bars by project. Hover over a project name in the legend to highlight it; the bars then show only that project’s time.

The chart includes only confirmed time blocks. The overview label 总投入 (Total time) is their sum across the selected dates and projects. Other records without timestamps are listed separately; the app does not infer when they occurred. The bottom chart covers the visible hours, so the 08:00–24:00 view excludes earlier time blocks.

This feature is included in version 2.2.0 and later.

![Time-of-day review with confirmed project time blocks and daily averages](docs/images/time-review.png)

**Project notes, deadlines and daily entries**

![Project notes](docs/images/project-notes.png)

**Activity clues, file changes and time blocks**

![Daily timeline](docs/images/day-timeline.png)

**Inspect the evidence behind a suggestion**

![Suggestion details](docs/images/clue-details.png)

## Download and run

Download a ZIP from [Releases](https://github.com/TianyiSongZJU/project-journal/releases/latest), rather than the automatically generated source archives.

| Platform | Package | Requirements |
| --- | --- | --- |
| macOS | project-journal-macos-universal.zip | macOS 13+, Apple Silicon or Intel |
| Windows | project-journal-windows-x64.zip | Windows x64, Microsoft WebView2 Runtime |

Extract the full package to a writable, permanent folder. On Mac, open 项目手记.app; on Windows, run 项目手记-Windows.exe. Keep the license materials provided with the download.

The Mac app is ad-hoc signed and has not been notarized by Apple. Windows builds do not have a paid code-signing certificate. Your OS may require explicit approval. Verify the download source before approving it. If WebView2 is missing, install it from [Microsoft](https://developer.microsoft.com/microsoft-edge/webview2/).

The Mac universal build has been built and signature-verified locally. The Windows version is cross-compiled and has not been tested on a Windows device. Compatibility reports from Windows users are welcome.

## First steps

1. In 项目 (Projects), create a project and write its goal or next steps.
2. Choose a project and click 记录 (Record), or select a date in 回顾 (Review) to enter a daily record. A note without time is fine.
3. Optionally enable foreground activity or bind a project folder under 记录 → 记录设置 (Record → Settings).
4. In 记录 (Record), select or adopt suggested time blocks, assign projects and review. Assigned blocks count toward project time when saved. Hover over a block to see its duration.
5. Use 回顾 (Review) to explore annual/monthly work and deadlines, or compare work hours across dates in 时段 (Time of day).

Monitoring is optional. Access to window titles depends on OS permissions, including macOS Accessibility permissions. File watching records metadata without reading document contents. The app does not record screenshots, keystroke contents, audio or video. Once an idle period exceeds the configured threshold, that idle time is deducted retrospectively. Computer activity may still differ from actual work.

### Background resource use

Two background components were measured on macOS in October 2026 using temporary folders.

| Test | Duration | Total CPU time | Peak resident memory |
| --- | ---: | ---: | ---: |
| Native file watcher with one file change | 75.02 s | User and system time both reported as 0.00 s at 0.01 s resolution | About 11.3 MB |
| Collection service idle after binding a folder | 45 s | 0.013398 s | About 13.5 MB |

During the idle test, the service performed no further scans, file checks, or writes after initialization. A separate comparison ran for about 3 minutes per setting on AC power, with permission to access window titles. With foreground activity enabled, the two components' combined average CPU use rose from 0.0028% to 0.0281% of one core. The sum of their individual peak resident memory readings rose from 29.3 MiB to 31.5 MiB. [Foreground activity measurements](src/tests/measurements/foreground-2026-10-23.json)

These measurements cover the macOS collection components. Main-window resource use and whole-device battery life require separate measurements.

## Your data

The app stores records in a sibling data/ folder. Keep the entire folder, including .english-layout, notes/, time/, activity/, history-content/ and backups/. Older installations may use a legacy layout. Do not manually rename files referenced by old indexes.

For one Mac and one Windows PC, see [encrypted Jianguoyun sync](docs/cloud-sync.md). Back up both data folders and disable directory sync before pairing. Source documents are stored separately, so bind their local folder on each device. Keep local preferences, monitoring settings and absolute folder paths specific to each device.

Finish saving and syncing on one device before editing on the next. The app checks revisions, warns about conflict copies and merges activity clues. Editing on multiple devices at once through a file-sync service can still cause conflicts. Keep independent backups. Local files are not encrypted. When updating, preserve your data and device settings and replace only the application files.

For a readable, complete conflict copy, go to 设置 → 同步副本 → 对比并合并 (Settings → Sync copies → Compare and merge). Review the differences side by side, then choose which items to apply. Items start unchecked. Records found only in the current version and the original copy are kept. If either version changes during review, compare them again before applying. Individual conflicting partition files can still be exported for inspection; settings, activity clues and history are outside the comparison.

![Side-by-side sync-copy comparison with fictional sample records](docs/images/sync-merge.png)

More details: [data and privacy](docs/privacy.md) (Chinese).

## Run the sample data

The generator refuses to overwrite an existing output directory. Run the demo in a new directory and keep it separate from your own journal.

```sh
python3 scripts/make-demo.py --output /tmp/project-journal-demo
cd src
go run . --ui-only --no-open --window-url --data-dir /tmp/project-journal-demo/data --auto-home /tmp/project-journal-demo/local
```

Open the full session URL containing `?token=` printed by the server and select **2026-10-28**. The demo has no folder bindings and monitoring is disabled.

## Build

Requires Go 1.24 or compatible. The Mac shell also requires Xcode Command Line Tools. Runtime Go dependencies are vendored.

```sh
git clone https://github.com/TianyiSongZJU/project-journal.git
cd project-journal
./scripts/build-macos.sh
# Or cross-compile Windows with: ./scripts/build-windows.sh
cd src
go test ./...
node --test tests/*.test.js
```

See [development notes](docs/development.md) for screenshots and license packaging. Do not commit personal data or logs.

## Contribute and license

When reporting an issue, include the OS and app version, steps to reproduce it, and the expected and actual behavior. Use fictional data. See [CONTRIBUTING](CONTRIBUTING.md) and [SECURITY](SECURITY.md).

Project code is [MIT licensed](LICENSE). Dependencies retain their respective terms in [THIRD_PARTY_NOTICES](THIRD_PARTY_NOTICES.md). The app icon was created with generative assistance; prompts and edit history are documented in assets/icons/设计说明.md.
