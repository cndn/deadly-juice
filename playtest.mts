#!/usr/bin/env bunx tsx
/**
 * Playwright play-test for Deadly Juice.
 *
 * Strategy:
 *  - Screen detection uses `.screen.is-active` class (set by Game.ts).
 *  - Waits for video 'ended' naturally (no currentTime hacks).
 *  - Captures a snapshot per detected screen-state transition, and extra
 *    snapshots during video playback so we can eyeball mid-shot frames.
 *
 * Output: `test-results/` directory with screenshots + playtest-report.json.
 */
import { chromium, type Page, type ConsoleMessage } from 'playwright';
import { mkdirSync, writeFileSync, rmSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const OUT = join(process.cwd(), 'test-results');
if (process.argv.includes('--clean')) {
    try { rmSync(OUT, { recursive: true, force: true }); } catch {}
}
mkdirSync(OUT, { recursive: true });

const HEADED = process.argv.includes('--headed');
const BASE = process.env.PLAYWRIGHT_BASE_URL ?? 'http://localhost:5173';
const MAX_STEPS = Number(process.env.PLAYTEST_STEPS ?? '80');

interface Shot { step: string; path: string; ts: number; active: string }

const shots: Shot[] = [];
const consoleMsgs: { type: string; text: string; ts: number }[] = [];
const netFails: { url: string; status: number; ts: number }[] = [];

async function activeScreen(page: Page): Promise<string> {
    return await page.evaluate(() => {
        const el = document.querySelector('.screen.is-active');
        if (!el) return 'none';
        const cls = (el.className || '').split(/\s+/).filter(Boolean);
        // Prefer the specific *-screen class
        const spec = cls.find((c) => c.endsWith('-screen'));
        return spec || cls.join(' ');
    });
}

async function snap(page: Page, step: string, active: string): Promise<void> {
    const path = join(OUT, `${String(shots.length).padStart(2, '0')}-${step}.png`);
    await page.screenshot({ path, fullPage: false });
    shots.push({ step, path, ts: Date.now(), active });
    console.log(`  📸 [${active}] ${step} → ${path.split('/').pop()}`);
}

async function waitForVideoEndedOrTimeout(page: Page, capPath: string | null, maxMs = 12_000): Promise<'ended' | 'timeout' | 'none'> {
    return await page.evaluate(async ({ maxMs }) => {
        const v = document.querySelector('video.video-el, video') as HTMLVideoElement | null;
        if (!v) return 'none';
        // If already ended, return.
        if (v.ended) return 'ended';
        // Ensure it's playing.
        if (v.paused) { try { await v.play(); } catch {} }
        return await new Promise<'ended' | 'timeout'>((resolve) => {
            const t = setTimeout(() => resolve('timeout'), maxMs);
            v.addEventListener('ended', () => { clearTimeout(t); resolve('ended'); }, { once: true });
        });
    }, { maxMs });
}

async function run() {
    const browser = await chromium.launch({ headless: !HEADED });
    const ctx = await browser.newContext({
        viewport: { width: 390, height: 844 },
        deviceScaleFactor: 2,
    });
    const page = await ctx.newPage();

    page.on('console', (msg: ConsoleMessage) => {
        consoleMsgs.push({ type: msg.type(), text: msg.text(), ts: Date.now() });
    });
    page.on('pageerror', (err) => {
        consoleMsgs.push({ type: 'pageerror', text: err.message, ts: Date.now() });
    });
    page.on('response', (res) => {
        if (res.status() >= 400) netFails.push({ url: res.url(), status: res.status(), ts: Date.now() });
    });

    console.log(`\n🎬 Opening ${BASE}`);
    await page.goto(BASE, { waitUntil: 'domcontentloaded' });
    await page.waitForLoadState('networkidle', { timeout: 15_000 }).catch(() => {});

    // Title.
    await page.waitForSelector('.title-main', { timeout: 10_000 }).catch(() => {});
    await page.waitForTimeout(400);
    await snap(page, 'title', await activeScreen(page));

    // Start.
    const startBtn = page.locator('[data-action="start"]');
    if ((await startBtn.count()) === 0) {
        console.log('❌ Start button missing'); await browser.close(); summarize(); process.exit(1);
    }
    await startBtn.click();
    await page.waitForTimeout(400);

    let lastActive = '';
    let boardHandled = new Set<string>();

    for (let step = 0; step < MAX_STEPS; step++) {
        const active = await activeScreen(page);
        const activeChanged = active !== lastActive;
        lastActive = active;

        if (activeChanged) {
            await page.waitForTimeout(500);
            await snap(page, `step${step}-enter-${active}`, active);
        }

        if (active === 'video-screen') {
            // mid-shot frame
            if (activeChanged) await page.waitForTimeout(1400);
            await snap(page, `step${step}-video-mid`, active);
            const outcome = await waitForVideoEndedOrTimeout(page, null, 14_000);
            console.log(`    ↳ video outcome: ${outcome}`);
            // Allow one frame for state to advance
            await page.waitForTimeout(400);
            continue;
        }

        if (active === 'board-screen') {
            // Only "play" a board once per entry. Click each origin a handful of
            // times to spawn items. Then invoke a dev hook if exposed.
            if (!boardHandled.has(active + step)) {
                const origins = page.locator('.origin-btn');
                const count = await origins.count();
                console.log(`    ↳ board origins: ${count}`);
                for (let i = 0; i < count; i++) {
                    for (let c = 0; c < 6; c++) {
                        await origins.nth(i).click({ timeout: 1500 }).catch(() => {});
                        await page.waitForTimeout(120);
                    }
                }
                await snap(page, `step${step}-board-after-origin`, active);

                const filled = await page.evaluate(() => {
                    const w = window as any;
                    if (typeof w.__devFulfillOrder === 'function') { w.__devFulfillOrder(); return true; }
                    return false;
                });
                if (filled) {
                    await page.waitForTimeout(500);
                    await snap(page, `step${step}-board-fulfilled`, active);
                }
                boardHandled.add(active + step);
            }
            await page.waitForTimeout(800);
            continue;
        }

        if (active === 'story-screen') {
            await page.click('body').catch(() => {});
            await page.waitForTimeout(400);
            continue;
        }

        if (active === 'screen') {
            // Could be outro. Check for outro-title.
            const outro = await page.locator('.outro-title').isVisible().catch(() => false);
            if (outro) {
                await snap(page, `step${step}-outro`, active);
                console.log(`  ✅ reached outro at step ${step}`);
                break;
            }
        }

        if (active === 'none') {
            // Dump full diagnostic state.
            const diag = await page.evaluate(() => {
                const w = window as any;
                const s = w.juice?.store?.getState?.();
                const beatsLen = w.juice?.BEATS?.length ?? 0;
                const activeScreen = w.juice?.game?.getActiveScreen?.() ?? null;
                const domScreens = Array.from(document.querySelectorAll('.screen')).map((el) => ({
                    class: (el.className || '').trim(),
                    active: el.classList.contains('is-active'),
                }));
                return { state: s, beatsLen, activeScreen, domScreens };
            });
            console.log('    ↳ none-state diag:', JSON.stringify(diag, null, 2).slice(0, 600));
            await page.waitForTimeout(600);
            continue;
        }

        await page.waitForTimeout(400);
    }

    await browser.close();
    summarize();
}

function summarize() {
    const errors = consoleMsgs.filter((m) => m.type === 'error' || m.type === 'pageerror');
    const warns = consoleMsgs.filter((m) => m.type === 'warning');
    const report = {
        totalShots: shots.length,
        consoleErrors: errors.length,
        consoleWarnings: warns.length,
        networkFailures: netFails.length,
        shots,
        errors: errors.slice(0, 30),
        warns: warns.slice(0, 20),
        netFails: netFails.slice(0, 50),
    };
    writeFileSync(join(OUT, 'playtest-report.json'), JSON.stringify(report, null, 2));
    console.log(`\n══════════════════════════════════════════════════════════════`);
    console.log(`📁 ${shots.length} screenshots`);
    console.log(`🔴 ${errors.length} console errors, ${warns.length} warnings`);
    console.log(`🌐 ${netFails.length} network 4xx/5xx`);
    if (errors.length > 0) {
        for (const e of errors.slice(0, 8)) console.log(`  • [${e.type}] ${e.text.slice(0, 180)}`);
    }
    if (netFails.length > 0) {
        for (const f of netFails.slice(0, 10)) console.log(`  • ${f.status} ${f.url}`);
    }
    console.log(`Report: ${join(OUT, 'playtest-report.json')}`);
}

run().catch((e) => { console.error(e); summarize(); process.exit(1); });
