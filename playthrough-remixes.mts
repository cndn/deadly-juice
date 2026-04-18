#!/usr/bin/env bunx tsx
/**
 * Playthrough test for the 3 studio-remixed deadly-juice sessions.
 *
 * For each session URL we:
 *   1. Load the preview (which loads the engine + applies GAME_TEMPLATE).
 *   2. Click Start on the title screen.
 *   3. Skip through the Sora 2 video beats for each act.
 *   4. Build the act's goal item via real pointer drags on the merge board.
 *   5. Verify the order-complete listener auto-advances.
 *   6. Finish the final Act 3 cross-chain combine (motor + whirlwind blade).
 *   7. Verify outro screen is reached.
 *
 * Exits 0 iff every session reaches outro with act1,act2,act3 completed.
 * Also captures the video overlay text rendered on the first shot so we
 * can confirm the stylish subtitle layer is showing.
 */
import { chromium, type Page } from 'playwright';

const URLS: Array<{ name: string; sid: string }> = [
    { name: 'mars',     sid: 'c237387c-77b6-43e4-917b-7f4919fb73c2' },
    { name: 'office',   sid: 'cb5bbf43-70f2-4e36-bf25-a1e56a049b65' },
    { name: 'medieval', sid: '231d55cb-25b0-4eb9-b3b0-5d1609ac07e9' },
];
const BASE = 'https://bachelor-european-character-ray.trycloudflare.com';

async function skipVideos(page: Page, maxSteps = 15): Promise<void> {
    for (let i = 0; i < maxSteps; i++) {
        const active = await page.evaluate(() =>
            document.querySelector('.screen.is-active')?.className ?? 'none',
        );
        if (!active.includes('video-screen')) return;
        const skip = await page.$('.video-skip');
        if (skip) await skip.click({ timeout: 2000 }).catch(() => {});
        await page.waitForTimeout(300);
    }
}

async function waitForBoard(page: Page, act: string, maxMs = 20_000): Promise<boolean> {
    const t0 = Date.now();
    while (Date.now() - t0 < maxMs) {
        const activeClass = await page.evaluate(() =>
            document.querySelector('.screen.is-active')?.className ?? 'none',
        );
        const state = await page.evaluate(() =>
            (window as unknown as { juice: { store: { getState: () => { currentAct: string } } } }).juice.store.getState(),
        );
        if (activeClass.includes('board-screen') && state.currentAct === act) return true;
        if (activeClass.includes('video-screen')) await skipVideos(page, 3);
        else await page.waitForTimeout(250);
    }
    return false;
}

type ItemSpec = { id: string; chainId: string; tier: number; x: number; y: number };

async function getItems(page: Page, chainId?: string, tier?: number): Promise<ItemSpec[]> {
    return page.evaluate(
        ([ch, tr]) => {
            const s = (window as unknown as { juice: { store: { getState: () => { inventory: Array<{ kind: string; item: ItemSpec }> } } } }).juice.store.getState();
            return s.inventory
                .filter((b) => b.kind === 'merge'
                    && (ch === undefined || b.item.chainId === ch)
                    && (tr === undefined || b.item.tier === tr))
                .map((b) => b.item);
        },
        [chainId, tier] as const,
    );
}

async function dragById(page: Page, srcId: string, dstId: string): Promise<void> {
    const src = await page.$(`.merge-item[data-item-id="${srcId}"]`);
    const dst = await page.$(`.merge-item[data-item-id="${dstId}"]`);
    if (!src || !dst) throw new Error(`missing node: src=${!!src} dst=${!!dst}`);
    const a = await src.boundingBox();
    const b = await dst.boundingBox();
    if (!a || !b) throw new Error('no bbox');
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.waitForTimeout(60);
    for (let i = 1; i <= 6; i++) {
        const t = i / 6;
        await page.mouse.move(
            a.x + a.width / 2 + (b.x + b.width / 2 - (a.x + a.width / 2)) * t,
            a.y + a.height / 2 + (b.y + b.height / 2 - (a.y + a.height / 2)) * t,
            { steps: 3 },
        );
        await page.waitForTimeout(25);
    }
    await page.mouse.up();
    await page.waitForTimeout(400);
}

async function tapOrigin(page: Page, chainId: string, times: number): Promise<void> {
    const btn = await page.$(`.origin-btn[data-chain="${chainId}"]`);
    if (!btn) throw new Error(`no origin for ${chainId}`);
    for (let i = 0; i < times; i++) {
        await btn.click({ timeout: 2000 });
        await page.waitForTimeout(240);
    }
}

async function buildTier(page: Page, chainId: string, targetTier: number): Promise<ItemSpec> {
    const need = Math.pow(2, targetTier - 1);
    await tapOrigin(page, chainId, need);
    for (let tier = 1; tier < targetTier; tier++) {
        let pool = await getItems(page, chainId, tier);
        while (pool.length >= 2) {
            await dragById(page, pool[0]!.id, pool[1]!.id);
            pool = await getItems(page, chainId, tier);
        }
    }
    const top = await getItems(page, chainId, targetTier);
    if (top.length < 1) throw new Error(`failed to build ${chainId} T${targetTier}`);
    return top[0]!;
}

async function captureOverlay(page: Page): Promise<string | null> {
    return page.evaluate(() => {
        const o = document.querySelector<HTMLElement>('.video-overlay-main');
        if (!o) return null;
        const style = getComputedStyle(o);
        if (style.display === 'none') return null;
        return o.textContent?.trim() ?? null;
    });
}

interface RunResult {
    name: string;
    url: string;
    pass: boolean;
    act1Overlay: string | null;
    completedActs: string[];
    active: string;
    errorCount: number;
    errorSample: string[];
    durationMs: number;
    stage: string;  // how far we got if failed
}

async function runOne(sid: string, name: string): Promise<RunResult> {
    const t0 = Date.now();
    const browser = await chromium.launch({ headless: true });
    const ctx = await browser.newContext({ viewport: { width: 430, height: 900 }, deviceScaleFactor: 2 });
    const page = await ctx.newPage();
    const errs: string[] = [];
    page.on('console', (m) => { if (m.type() === 'error') errs.push(`[console] ${m.text()}`); });
    page.on('pageerror', (e) => errs.push(`[pageerror] ${e.message}`));

    const url = `${BASE}/api/remix/${sid}/preview`;
    let stage = 'init';
    let act1Overlay: string | null = null;
    try {
        stage = 'load';
        await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
        await page.waitForSelector('[data-action="start"]', { timeout: 45_000 });

        stage = 'start';
        await page.click('[data-action="start"]');
        await page.waitForTimeout(2000);
        act1Overlay = await captureOverlay(page);

        stage = 'act1';
        if (!await waitForBoard(page, 'act1', 30_000)) throw new Error('did not reach Act 1 board');
        console.log(`  [${name}] Act 1 board — building lens T4`);
        await buildTier(page, 'lens', 4);
        await page.waitForTimeout(1000);

        stage = 'act2';
        if (!await waitForBoard(page, 'act2', 30_000)) throw new Error('did not reach Act 2 board');
        console.log(`  [${name}] Act 2 board — building tool T5`);
        await buildTier(page, 'tool', 5);
        await page.waitForTimeout(1000);

        stage = 'act3';
        if (!await waitForBoard(page, 'act3', 30_000)) throw new Error('did not reach Act 3 board');
        console.log(`  [${name}] Act 3 board — building motor + whirlwind blade`);
        const motor = await buildTier(page, 'blender_power', 4);
        const blade = await buildTier(page, 'blender_blade', 3);
        await dragById(page, motor.id, blade.id);
        await page.waitForTimeout(1500);

        stage = 'outro';
        await skipVideos(page, 40);

        const end = await page.evaluate(() => {
            const s = (window as unknown as { juice: { store: { getState: () => { completedActs: string[] } } } }).juice.store.getState();
            const active = document.querySelector('.screen.is-active')?.className ?? 'none';
            return { completed: s.completedActs, active };
        });
        const pass = end.completed.includes('act1')
            && end.completed.includes('act2')
            && end.completed.includes('act3')
            && end.active.includes('outro-screen');
        await page.screenshot({ path: `/tmp/play-${name}-final.png` });

        return {
            name, url, pass,
            act1Overlay,
            completedActs: end.completed,
            active: end.active,
            errorCount: errs.length,
            errorSample: errs.slice(0, 3),
            durationMs: Date.now() - t0,
            stage: 'outro',
        };
    } catch (err) {
        console.log(`  [${name}] FAIL at stage=${stage}: ${(err as Error).message}`);
        await page.screenshot({ path: `/tmp/play-${name}-fail.png` }).catch(() => {});
        const end = await page.evaluate(() => {
            const s = (window as unknown as { juice?: { store?: { getState?: () => { completedActs?: string[] } } } }).juice?.store?.getState?.();
            const active = document.querySelector('.screen.is-active')?.className ?? 'none';
            return { completed: s?.completedActs ?? [], active };
        }).catch(() => ({ completed: [] as string[], active: 'unknown' }));
        return {
            name, url, pass: false,
            act1Overlay,
            completedActs: end.completed ?? [],
            active: end.active,
            errorCount: errs.length,
            errorSample: errs.slice(0, 5),
            durationMs: Date.now() - t0,
            stage,
        };
    } finally {
        await browser.close();
    }
}

async function main(): Promise<number> {
    console.log(`Playthrough — ${URLS.length} sessions`);
    const results: RunResult[] = [];
    for (const { name, sid } of URLS) {
        console.log(`→ ${name}`);
        const r = await runOne(sid, name);
        results.push(r);
    }
    console.log('\n═══ Summary ═══');
    let pass = 0;
    for (const r of results) {
        console.log(`  ${r.pass ? '✅' : '❌'} ${r.name.padEnd(10)} stage=${r.stage.padEnd(6)} completed=${r.completedActs.join(',').padEnd(15)} overlay="${(r.act1Overlay ?? '').slice(0, 40)}" errs=${r.errorCount} ${(r.durationMs / 1000).toFixed(1)}s`);
        if (r.errorCount > 0) {
            for (const e of r.errorSample) console.log(`       ${e.slice(0, 120)}`);
        }
        if (r.pass) pass++;
    }
    console.log(`\n${pass}/${results.length} passed`);
    return pass === results.length ? 0 : 1;
}

main().then((code) => process.exit(code), (e) => { console.error(e); process.exit(1); });
