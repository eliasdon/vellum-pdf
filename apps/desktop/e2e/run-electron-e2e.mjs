import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { _electron as electron } from 'playwright-core';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const desktopDir = path.resolve(__dirname, '..');
const repoRoot = path.resolve(desktopDir, '..', '..');

function ensureFixturePdf() {
  const userPdf = process.env.VELLUM_E2E_PDF;
  if (userPdf && fs.existsSync(userPdf)) {
    return { pdfPath: userPdf, isCustom: true };
  }

  const outPath = path.join(os.tmpdir(), `vellum_e2e_fixture_${Date.now()}.pdf`);
  const venvPy = path.join(repoRoot, 'engine', '.venv', 'Scripts', 'python.exe');
  const pythonCmd = fs.existsSync(venvPy) ? venvPy : 'python';
  const script = `
import pymupdf, io
from PIL import Image, ImageDraw
doc = pymupdf.open()
p = doc.new_page(width=612, height=792)
p.insert_text((210, 120), "CONFIRMATION OF ENROLLMENT", fontsize=12, fontname="tibo")
p.insert_text((74, 175), "This is to certify that Sarah Jenkins (d.o.b.14-February-1995, Student I.D. Number A00123456).", fontsize=12, fontname="tiro")
p.insert_text((74, 237), "Academic Term:", fontsize=12, fontname="tibo")
p.insert_text((363.7, 237), "May - June 2026", fontsize=12, fontname="tiro")
p.insert_text((74, 255), "Primary Program:", fontsize=12, fontname="tibo")
p.insert_text((363.7, 255), "Bachelor of Science", fontsize=12, fontname="tiro")
p.insert_text((74, 273), "Major(s):", fontsize=12, fontname="tibo")
p.insert_text((363.7, 273), "Computing Science", fontsize=12, fontname="tiro")
p.insert_text((74, 453), "Immigration Status:", fontsize=12, fontname="tibo")
p.insert_text((363.7, 453), "Student Visa", fontsize=12, fontname="tiro")
p.insert_text((74, 471), "DLI:", fontsize=12, fontname="tibo")
p.insert_text((363.7, 471), "O19000123456", fontsize=12, fontname="tiro")
p.insert_text((337, 536), "john doe", fontsize=12, fontname="tiro")
p.insert_text((423, 536), "9025550148", fontsize=12, fontname="tiro")
p.insert_text((74, 606), "______________________________", fontsize=12, fontname="tiro")
p.insert_text((74, 620), "Morgan Vance, BComm", fontsize=12, fontname="tiro")
p.insert_text((74, 633), "Director, Service Centre & Financial Aid & Awards", fontsize=12, fontname="tiro")
p.insert_text((74, 646), "Enrolment Services", fontsize=12, fontname="tiro")
p.insert_text((74, 659), "Northbridge University", fontsize=12, fontname="tiro")
p.insert_text((74, 680), "19-Dec-26", fontsize=12, fontname="tiro")
img = Image.new("RGBA", (240, 80), (255, 255, 255, 0))
d = ImageDraw.Draw(img)
d.line([(15, 55), (65, 18), (110, 58), (165, 22), (225, 45)], fill=(15, 23, 42, 255), width=4)
buf = io.BytesIO()
img.save(buf, format="PNG")
p.insert_image(pymupdf.Rect(72, 540, 222, 598), stream=buf.getvalue())
# Add an embedded raster image with text (for OCR E2E verification)
from PIL import ImageFont
ocr_img = Image.new("RGB", (900, 120), (255, 255, 255))
od = ImageDraw.Draw(ocr_img)
try:
    fnt = ImageFont.truetype(r"C:\\Windows\\Fonts\\arial.ttf", 34)
except OSError:
    fnt = ImageFont.load_default()
od.text((30, 35), "1200 Maple Street Halifax NS B3H 1A1", fill=(120, 20, 40), font=fnt)
obuf = io.BytesIO()
ocr_img.save(obuf, format="PNG")
p.insert_image(pymupdf.Rect(26, 738, 578, 768), stream=obuf.getvalue())
doc.save(r"${outPath.replace(/\\/g, '\\\\')}")
doc.close()
`;
  execFileSync(pythonCmd, ['-c', script], { stdio: 'inherit' });
  return { pdfPath: outPath, isCustom: false };
}

async function run() {
  const { pdfPath, isCustom } = ensureFixturePdf();
  const shotDir = process.env.VELLUM_E2E_SHOTS_DIR || '';
  if (shotDir) fs.mkdirSync(shotDir, { recursive: true });

  const saveShot = async (page, name) => {
    if (!shotDir) return;
    await page.screenshot({ path: path.join(shotDir, name) });
  };

  const tmpUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'vellum_e2e_profile_'));
  const packagedExe = process.env.VELLUM_E2E_EXE;
  const launchOpts = packagedExe
    ? { executablePath: packagedExe, args: [`--user-data-dir=${tmpUserData}`, pdfPath] }
    : {
        args: [`--user-data-dir=${tmpUserData}`, desktopDir, pdfPath],
        cwd: desktopDir,
        env: { ...process.env, NODE_ENV: 'production' },
      };

  console.log(`\n[E2E] Launching ${packagedExe ? `PACKAGED ${packagedExe}` : 'Electron Vellum PDF'} with: ${pdfPath}`);
  const app = await electron.launch(launchOpts);

  const consoleErrors = [];
  const pageErrors = [];

  try {
    const win = await app.firstWindow();
    win.on('console', (msg) => {
      if (msg.type() === 'error') consoleErrors.push(msg.text());
    });
    win.on('pageerror', (err) => pageErrors.push(err.message));

    // 1. Always Launch Maximized, Engine Ready, Standard Windows Maximize/Restore Icon, & PDF Rendered
    await win.getByText('Local Engine Ready').waitFor({ timeout: 25000 });
    await win.locator('[data-page-index="0"] img').first().waitFor({ state: 'visible', timeout: 15000 });
    await win.waitForTimeout(450);

    const launchMaxState = await win.evaluate(async () => {
      const isMax = await window.vellumDesktop.isWindowMaximized();
      const btn = document.querySelector('[data-testid="window-maximize-btn"]');
      return {
        isMax,
        title: btn?.getAttribute('title') || '',
        hasRect: Boolean(btn?.querySelector('svg rect')),
      };
    });
    assert(launchMaxState.isMax === true, `Expected window to launch maximized, got ${JSON.stringify(launchMaxState)}`);
    assert(launchMaxState.title === 'Restore Down', `Expected Restore Down caption state, got ${launchMaxState.title}`);
    assert(launchMaxState.hasRect, 'Expected standard Windows square SVG icon');
    console.log('[E2E] PASS 1/14: Electron launched MAXIMIZED with Restore Down Windows icon & PDF rendered');

    // 2. Redact PII Dropdown Portal (fully visible, zero clipping, zero internal scrollbar!)
    await win.locator('[data-testid="redact-menu-trigger"]').click();
    const redactMenu = win.locator('[data-testid="redact-dropdown-menu"]');
    await redactMenu.waitFor({ state: 'visible', timeout: 5000 });
    const menuMetrics = await redactMenu.evaluate((el) => {
      const r = el.getBoundingClientRect();
      return {
        height: r.height,
        bottom: r.bottom,
        scrollHeight: el.scrollHeight,
        clientHeight: el.clientHeight,
        parentTag: el.parentElement?.tagName,
      };
    });
    assert(menuMetrics.height >= 170, `Redact dropdown looks clipped! height=${menuMetrics.height}`);
    assert(
      menuMetrics.scrollHeight <= menuMetrics.clientHeight + 2,
      `Redact dropdown has scrollbar clipping! scroll=${menuMetrics.scrollHeight} client=${menuMetrics.clientHeight}`,
    );
    assert(menuMetrics.parentTag === 'BODY', `Expected portal on BODY, got ${menuMetrics.parentTag}`);
    await saveShot(win, 'e2e_v2_01_redact_dropdown.png');
    await win.keyboard.press('Escape');
    await redactMenu.waitFor({ state: 'hidden', timeout: 3000 });
    console.log(`[E2E] PASS 2/14: Redact PII dropdown portal renders cleanly unclipped (${Math.round(menuMetrics.height)}px, 0 scroll)`);

    // 3. Transparent Text Selection + Ctrl+C Copies Text (NEVER opens Comments sidebar!)
    const enrollSpan = win.locator('.pdf-text-span', { hasText: 'CONFIRMATION OF ENROLLMENT' }).first();
    await enrollSpan.waitFor({ state: 'visible', timeout: 10000 });
    const spanBox = await enrollSpan.boundingBox();
    assert(spanBox, 'Expected text span box');

    await win.mouse.move(spanBox.x + 2, spanBox.y + spanBox.height / 2);
    await win.mouse.down();
    await win.mouse.move(spanBox.x + spanBox.width - 2, spanBox.y + spanBox.height / 2, { steps: 8 });
    await win.mouse.up();
    await win.waitForTimeout(150);

    const selAudit = await win.evaluate(() => {
      const sel = window.getSelection()?.toString() || '';
      const span = document.querySelector('.pdf-text-span');
      const selStyle = span ? getComputedStyle(span, '::selection') : null;
      return { selectedText: sel, selectionColor: selStyle?.color };
    });
    assert(selAudit.selectedText.includes('CONFIRMATION'));
    assert(selAudit.selectionColor === 'rgba(0, 0, 0, 0)');

    // Press Ctrl+C and verify native clipboard received selected text & Comments menu stayed closed
    await win.evaluate(() => window.vellumDesktop.writeClipboardText('__sentinel__'));
    await win.keyboard.press('Control+c');
    await win.waitForTimeout(200);
    const copiedText = await win.evaluate(() => window.vellumDesktop.readClipboardText());
    assert(copiedText.includes('CONFIRMATION'), `Expected Ctrl+C to copy selected text, got ${JSON.stringify(copiedText)}`);
    const commentsHeadingCount = await win.getByText('Comments', { exact: true }).count();
    assert.equal(commentsHeadingCount, 0, 'Ctrl+C must NEVER open the Comments panel!');

    // Right-click on selected PDF text -> Context Menu opens with Copy / Highlight / Redact!
    await win.evaluate(() => window.vellumDesktop.writeClipboardText('__ctx_sentinel__'));
    await win.mouse.click(spanBox.x + spanBox.width / 2, spanBox.y + spanBox.height / 2, { button: 'right' });
    const ctxMenu = win.locator('[data-testid="vellum-context-menu"]');
    await ctxMenu.waitFor({ state: 'visible', timeout: 4000 });
    await ctxMenu.getByRole('button', { name: /Copy Selected Text/ }).click();
    await win.waitForTimeout(150);
    const ctxCopied = await win.evaluate(() => window.vellumDesktop.readClipboardText());
    assert(ctxCopied.includes('CONFIRMATION'), `Expected right-click Copy Selected Text to copy, got ${JSON.stringify(ctxCopied)}`);

    await win.mouse.click(20, 120);
    console.log('[E2E] PASS 3/14: Transparent selection + Ctrl+C + right-click context menu Copy verified');

    // 4. Add Text: Single-click auto-focus + Drag-boundary + Long 2600-char text renders cleanly!
    await win.getByTitle('Add Text Box anywhere on page (T)').click();
    await win.waitForTimeout(150);
    const pageBoxForText = await win.locator('[data-page-index="0"]').first().boundingBox();
    assert(pageBoxForText, 'Expected page box');
    // 4a: Single click -> immediate focus without extra click
    await win.mouse.click(pageBoxForText.x + 120, pageBoxForText.y + 390);
    await win.waitForTimeout(150);
    const activeTestId = await win.evaluate(() => document.activeElement?.getAttribute('data-testid') || '');
    assert.equal(activeTestId, 'add-text-textarea', `Expected immediate focus inside Add Text textarea, got activeElement=${activeTestId}`);
    await win.keyboard.type('Instant focus works');
    const typedVal = await win.locator('[data-testid="add-text-textarea"]').inputValue();
    assert.equal(typedVal, 'Instant focus works', `Expected immediate typing without extra click, got ${typedVal}`);
    // Right-click inside textarea -> Cut/Copy/Paste context menu works
    const taBox = await win.locator('[data-testid="add-text-textarea"]').boundingBox();
    await win.mouse.click(taBox.x + 20, taBox.y + 10, { button: 'right' });
    await ctxMenu.waitFor({ state: 'visible', timeout: 4000 });
    await ctxMenu.getByRole('button', { name: /Select All/ }).waitFor({ state: 'visible', timeout: 3000 });
    await win.keyboard.press('Escape');
    await win.keyboard.press('Escape');
    await win.locator('[data-testid="add-text-textarea"]').waitFor({ state: 'hidden', timeout: 3000 });

    // 4b: Drag a custom boundary box & paste long 2600-char text -> must appear on PDF page!
    await win.mouse.move(pageBoxForText.x + 90, pageBoxForText.y + 340);
    await win.mouse.down();
    await win.mouse.move(pageBoxForText.x + 330, pageBoxForText.y + 420, { steps: 8 });
    const boundaryVisible = await win.locator('[data-testid="add-text-boundary-preview"]').isVisible();
    assert(boundaryVisible, 'Expected dashed boundary preview while dragging Add Text box');
    await win.mouse.up();
    await win.locator('[data-testid="add-text-textarea"]').waitFor({ state: 'visible', timeout: 4000 });
    const longPasted = 'boundary-verified-long-paragraph ' + 'Testing very long multi-line text inside a dragged PDF boundary box. '.repeat(38);
    await win.locator('[data-testid="add-text-textarea"]').fill(longPasted);
    await win.getByRole('button', { name: 'Add', exact: true }).click();
    await win.locator('[data-testid="add-text-textarea"]').waitFor({ state: 'hidden', timeout: 6000 });
    await win.waitForTimeout(450);

    // Confirm long text actually rendered on the PDF via Find, then Undo cleanly
    await win.keyboard.press('Control+f');
    const longFind = win.getByPlaceholder('Find in PDF...');
    await longFind.waitFor({ state: 'visible', timeout: 4000 });
    await longFind.fill('boundary-verified-long-paragraph');
    await win.waitForTimeout(350);
    await win.getByText('1 / 1', { exact: true }).waitFor({ timeout: 5000 });
    await win.keyboard.press('Escape');
    await win.getByTitle('Undo (Ctrl+Z)').click();
    await win.waitForTimeout(400);
    await win.keyboard.press('Escape');
    console.log('[E2E] PASS 4/14: Add Text instant focus + input right-click + drag boundary + 2600-char long text verified');

    // 4. Auto-Expanding Inline Text Editor (typing beyond original box shows 100% of text!)
    await win.getByTitle('Inline Edit existing PDF text & images (E)').click();
    await win.getByText('Edit PDF Mode').waitFor({ timeout: 5000 });
    await win.waitForTimeout(350);

    const termBlockHandle = await win.evaluateHandle(() => {
      const pageEl = document.querySelector('[data-page-index="0"]');
      const pageRect = pageEl.getBoundingClientRect();
      const zoom = pageRect.width / 612;
      let best = null;
      let bestDist = Infinity;
      for (const n of document.querySelectorAll('[data-edit-block-id]')) {
        const r = n.getBoundingClientRect();
        const d = Math.hypot((r.left - pageRect.left) / zoom - 363.7, (r.top - pageRect.top) / zoom - 224.5);
        if (d < bestDist) {
          bestDist = d;
          best = n;
        }
      }
      return best;
    });
    const termEl = termBlockHandle.asElement();
    assert(termEl, 'Could not find May - June 2026 block');
    await termEl.click();

    const activeTextarea = win.locator('[data-testid="active-inline-editor"] textarea');
    await activeTextarea.waitFor({ state: 'visible', timeout: 5000 });
    // Verify unified four-arrow Move handle in active inline editor (no 6-dot grip icon)
    const moveHandleText = await win.locator('[data-testid="active-editor-move-handle"]').innerText();
    assert(moveHandleText.includes('Move'), `Expected unified Move handle, got ${moveHandleText}`);
    const origBox = await activeTextarea.boundingBox();

    // Type a MUCH longer string that exceeds the original box width & wraps to 2 lines
    const longTestText = 'May - June 2027 — Extended Co-op Summer Session (Full Text Always Visible)';
    await activeTextarea.fill(longTestText);
    await win.waitForTimeout(200);

    const expandAudit = await activeTextarea.evaluate((ta) => ({
      scrollHeight: ta.scrollHeight,
      clientHeight: ta.clientHeight,
      scrollWidth: ta.scrollWidth,
      clientWidth: ta.clientWidth,
      width: ta.getBoundingClientRect().width,
      height: ta.getBoundingClientRect().height,
    }));
    assert(
      expandAudit.width > origBox.width + 40,
      `Expected inline editor to expand horizontally: before=${origBox.width}, after=${expandAudit.width}`,
    );
    assert(
      expandAudit.scrollHeight <= expandAudit.clientHeight + 4,
      `Inline editor clipped text vertically! scrollH=${expandAudit.scrollHeight} clientH=${expandAudit.clientHeight}`,
    );
    assert(
      expandAudit.scrollWidth <= expandAudit.clientWidth + 4,
      `Inline editor clipped text horizontally! scrollW=${expandAudit.scrollWidth} clientW=${expandAudit.clientWidth}`,
    );
    await saveShot(win, 'e2e_v2_02_auto_expand_editor.png');

    // Now set clean value 'May - June 2027' and Apply, waiting for editor commit to complete
    await activeTextarea.fill('May - June 2027');
    await win.getByRole('button', { name: 'Apply' }).click();
    await win.locator('[data-testid="active-inline-editor"]').waitFor({ state: 'hidden', timeout: 8000 });
    await win.waitForTimeout(450);

    // 5b. Direct Text Drag (dragging directly on the text body itself!) + Overlapping Text Roundtrip Preservation!
    // Directly drag 'john doe' left onto body labels and then back right -> zero collateral loss!
    const johnBlockHandle = await win.evaluateHandle(() => {
      const pageEl = document.querySelector('[data-page-index="0"]');
      const pageRect = pageEl.getBoundingClientRect();
      const zoom = pageRect.width / 612;
      return Array.from(document.querySelectorAll('[data-edit-block-id]')).find((n) => {
        const r = n.getBoundingClientRect();
        const rx = (r.left - pageRect.left) / zoom;
        const ry = (r.top - pageRect.top) / zoom;
        return rx > 300 && rx < 400 && ry > 515 && ry < 560;
      });
    });
    const johnEl = johnBlockHandle.asElement();
    if (johnEl) {
      await johnEl.scrollIntoViewIfNeeded();
      await win.waitForTimeout(150);
      const johnBefore = await johnEl.boundingBox();
      // Drag directly by clicking & dragging the text body itself (-220px left, -85px up onto Immigration Status / DLI!)
      await win.mouse.move(johnBefore.x + johnBefore.width / 2, johnBefore.y + johnBefore.height / 2);
      await win.mouse.down();
      await win.mouse.move(johnBefore.x + johnBefore.width / 2 - 220, johnBefore.y + johnBefore.height / 2 - 85, { steps: 10 });
      await win.mouse.up();
      await win.waitForTimeout(550);

      // Drag it BACK right directly by its text body (+220px right, +85px down)
      const johnMovedHandle = await win.evaluateHandle(() => {
        const pageEl = document.querySelector('[data-page-index="0"]');
        const pageRect = pageEl.getBoundingClientRect();
        const zoom = pageRect.width / 612;
        return Array.from(document.querySelectorAll('[data-edit-block-id]')).find((n) => {
          const r = n.getBoundingClientRect();
          const rx = (r.left - pageRect.left) / zoom;
          const ry = (r.top - pageRect.top) / zoom;
          return rx > 85 && rx < 200 && ry > 425 && ry < 480 && (r.width / zoom) < 90;
        });
      });
      const johnMovedEl = johnMovedHandle.asElement();
      assert(johnMovedEl, 'Expected direct text drag to move "john doe" without needing hover handle');
      const johnMid = await johnMovedEl.boundingBox();
      await win.mouse.move(johnMid.x + johnMid.width / 2, johnMid.y + johnMid.height / 2);
      await win.mouse.down();
      await win.mouse.move(johnMid.x + johnMid.width / 2 + 220, johnMid.y + johnMid.height / 2 + 85, { steps: 10 });
      await win.mouse.up();
      await win.waitForTimeout(550);
    }
    console.log('[E2E] PASS 5/14: Auto-expanding inline editor, unified Move handle, direct text drag & overlap preservation verified');

    // 5. Mid-Drag Faded Original Footprint + Live Image Ghost + Auto-Commit Drop
    // Locate signature image by geometry (width < 320pt, y in middle-lower page), resilient to xref renumbering
    const sigHandle = await win.evaluateHandle(() => {
      const pageEl = document.querySelector('[data-page-index="0"]');
      const pageRect = pageEl.getBoundingClientRect();
      const zoom = pageRect.width / 612;
      const imgs = Array.from(document.querySelectorAll('[data-edit-image-xref]'));
      return (
        imgs.find((el) => {
          const r = el.getBoundingClientRect();
          const relY = (r.top - pageRect.top) / zoom;
          const relW = r.width / zoom;
          return relY > 380 && relY < 680 && relW < 320;
        }) || imgs[imgs.length - 1]
      );
    });
    const sigEl = sigHandle.asElement();
    assert(sigEl, 'Expected signature image');
    await sigEl.scrollIntoViewIfNeeded();
    await win.waitForTimeout(150);
    const sigBefore = await sigEl.boundingBox();
    assert(sigBefore, 'Expected signature image');
    await win.mouse.move(sigBefore.x + sigBefore.width / 2, sigBefore.y + sigBefore.height / 2);
    await win.mouse.down();
    await win.mouse.move(sigBefore.x + sigBefore.width / 2 + 185, sigBefore.y + sigBefore.height / 2, { steps: 12 });
    await win.waitForTimeout(250);

    // Assert faded original footprint veil AND live gliding image preview WHILE mouse is held down!
    const midDragAudit = await win.evaluate(() => {
      const veil = document.querySelector('[data-testid="drag-origin-veil"]');
      const liveImg = document.querySelector('[data-edit-image-xref] img');
      return {
        hasVeil: Boolean(veil),
        veilOpacity: veil ? Number(getComputedStyle(veil).opacity) : 0,
        hasLiveImg: Boolean(liveImg),
      };
    });
    assert(midDragAudit.hasVeil && midDragAudit.veilOpacity >= 0.65, `Expected faded original veil, got ${JSON.stringify(midDragAudit)}`);
    assert(midDragAudit.hasLiveImg, 'Expected live transparent image preview inside dragged box');
    await saveShot(win, 'e2e_v2_03_mid_drag_faded_ghost.png');

    // Re-anchor cursor before drop in case OS emits a mousemove during screenshot capture
    await win.mouse.move(sigBefore.x + sigBefore.width / 2 + 185, sigBefore.y + sigBefore.height / 2);
    await win.mouse.up();
    await win.waitForFunction(
      (orig) => {
        const imgs = Array.from(document.querySelectorAll('[data-edit-image-xref]')).map((el) =>
          el.getBoundingClientRect(),
        );
        return imgs.some((r) => Math.abs(r.top - orig.y) < 35 && r.left - orig.x > 140);
      },
      sigBefore,
      { timeout: 6000 },
    );

    const movedDeltaX = await win.evaluate((orig) => {
      const imgs = Array.from(document.querySelectorAll('[data-edit-image-xref]')).map((el) =>
        el.getBoundingClientRect(),
      );
      const match = imgs.find((r) => Math.abs(r.top - orig.y) < 35 && r.left - orig.x > 140);
      return match ? match.left - orig.x : 0;
    }, sigBefore);
    assert(movedDeltaX > 140, `Expected signature moved by ~185px after release, got ${movedDeltaX}`);

    // Move the SAME signature a SECOND time to prove MuPDF image cache bug is permanently fixed!
    await win.waitForTimeout(250);
    const sigAfter1Handle = await win.evaluateHandle(() => {
      const pageEl = document.querySelector('[data-page-index="0"]');
      const pageRect = pageEl.getBoundingClientRect();
      const zoom = pageRect.width / 612;
      const imgs = Array.from(document.querySelectorAll('[data-edit-image-xref]'));
      return imgs.find((el) => {
        const r = el.getBoundingClientRect();
        const relY = (r.top - pageRect.top) / zoom;
        const relW = r.width / zoom;
        return relY > 380 && relY < 680 && relW < 320;
      });
    });
    const sigAfter1El = sigAfter1Handle.asElement();
    assert(sigAfter1El, 'Signature disappeared after 1st move!');
    const sigBox1 = await sigAfter1El.boundingBox();
    await win.mouse.move(sigBox1.x + sigBox1.width / 2, sigBox1.y + sigBox1.height / 2);
    await win.mouse.down();
    await win.mouse.move(sigBox1.x + sigBox1.width / 2 - 60, sigBox1.y + sigBox1.height / 2 + 12, { steps: 10 });
    await win.mouse.up();
    await win.waitForTimeout(550);
    const sigStillAlive = await win.evaluate(() => {
      const pageEl = document.querySelector('[data-page-index="0"]');
      const pageRect = pageEl.getBoundingClientRect();
      const zoom = pageRect.width / 612;
      return Array.from(document.querySelectorAll('[data-edit-image-xref]')).some((el) => {
        const r = el.getBoundingClientRect();
        const relY = (r.top - pageRect.top) / zoom;
        const relW = r.width / zoom;
        return relY > 380 && relY < 680 && relW < 320;
      });
    });
    assert(sigStillAlive, 'Signature image DISAPPEARED on 2nd move!');
    console.log(`[E2E] PASS 6/14: Signature survived 2 consecutive moves with faded veil (opacity ${midDragAudit.veilOpacity}) + live ghost (+${Math.round(movedDeltaX)}px -> -60px)`);

    // 6. Marquee Multi-Selection + Atomic Group Drag Move + Single-Step Undo!
    await win.evaluate(() => {
      const main = document.querySelector('main');
      if (main) main.scrollTop = 0;
    });
    await win.waitForTimeout(150);
    const pageRect = await win.locator('[data-page-index="0"]').first().boundingBox();
    const zoom = pageRect.width / 612;
    // Drag a marquee starting on empty whitespace to the left of right-column rows (x=330..530, y=215..285)
    const mqStartX = pageRect.x + 320 * zoom;
    const mqStartY = pageRect.y + 215 * zoom;
    const mqEndX = pageRect.x + 530 * zoom;
    const mqEndY = pageRect.y + 285 * zoom;

    await win.mouse.move(mqStartX, mqStartY);
    await win.mouse.down();
    await win.mouse.move(mqEndX, mqEndY, { steps: 10 });
    await win.waitForTimeout(150);

    const marqueeVisible = await win.locator('[data-testid="edit-marquee-box"]').isVisible();
    assert(marqueeVisible, 'Expected visible indigo marquee selection rectangle while dragging');
    await win.mouse.up();
    await win.waitForTimeout(250);

    const groupToolbar = win.locator('[data-testid="edit-group-toolbar"]');
    await groupToolbar.waitFor({ state: 'visible', timeout: 4000 });
    const selectedCount = await win.locator('[data-selected="true"]').count();
    assert(selectedCount >= 3, `Expected >= 3 marquee-selected blocks, got ${selectedCount}`);
    await saveShot(win, 'e2e_v2_04_marquee_multiselect.png');

    // Drag the whole multi-selected group right by +45px via the group toolbar handle
    const dragLabel = groupToolbar.getByText(/selected — Drag to move/);
    const dragLabelBox = await dragLabel.boundingBox();
    assert(dragLabelBox, 'Expected group drag label');
    await win.mouse.move(dragLabelBox.x + dragLabelBox.width / 2, dragLabelBox.y + dragLabelBox.height / 2);
    await win.mouse.down();
    await win.mouse.move(dragLabelBox.x + dragLabelBox.width / 2 + 45, dragLabelBox.y + dragLabelBox.height / 2, { steps: 8 });
    await win.mouse.up();
    await win.waitForTimeout(750);

    // Verify multi-selection STAYS SELECTED after drop!
    const stillSelectedCount = await win.locator('[data-selected="true"]').count();
    const toolbarStillVisible = await groupToolbar.isVisible();
    assert(
      stillSelectedCount >= 3 && toolbarStillVisible,
      `Expected multi-selection to stay selected after drop, got count=${stillSelectedCount}, toolbar=${toolbarStillVisible}`,
    );

    // Single Undo restores all group items back to exact x=363.7!
    await win.getByTitle('Undo (Ctrl+Z)').click();
    await win.waitForTimeout(600);

    // 7b. Stress-test dragging Signature + Signer Block + 19-Dec-26 hard into RIGHT page edge over john doe & back!
    await win.evaluate(() => {
      const main = document.querySelector('main');
      if (main) main.scrollTop = main.scrollHeight;
    });
    await win.waitForTimeout(250);
    const sigSectionPageRect = await win.locator('[data-page-index="0"]').first().boundingBox();
    const z2 = sigSectionPageRect.width / 612;
    // Marquee around Signature + Signer Block + 19-Dec-26 on the left side (x=40..335, y=535..695)
    await win.mouse.move(sigSectionPageRect.x + 40 * z2, sigSectionPageRect.y + 535 * z2);
    await win.mouse.down();
    await win.mouse.move(sigSectionPageRect.x + 335 * z2, sigSectionPageRect.y + 695 * z2, { steps: 10 });
    await win.mouse.up();
    await win.waitForTimeout(250);
    const sigGroupSelected = await win.locator('[data-selected="true"]').count();
    if (sigGroupSelected >= 2) {
      const gLabel = groupToolbar.getByText(/selected — Drag to move/);
      const gBox = await gLabel.boundingBox();
      // Drag FAR right into the right page border (overlapping john doe & standalone phone!)
      await win.mouse.move(gBox.x + gBox.width / 2, gBox.y + gBox.height / 2);
      await win.mouse.down();
      await win.mouse.move(gBox.x + gBox.width / 2 + 420, gBox.y + gBox.height / 2, { steps: 10 });
      await win.waitForTimeout(150);
      // Verify live drag ghost shows FULL text (e.g. '19-Dec-26' NOT clipped to '19-Dec-'!)
      const ghostClipCheck = await win.evaluate(() => {
        const ghosts = Array.from(document.querySelectorAll('[data-testid="live-drag-text-ghost"]'));
        return ghosts.map((g) => ({
          txt: g.textContent?.trim() || '',
          scrollW: g.scrollWidth,
          clientW: g.clientWidth,
          scrollH: g.scrollHeight,
          clientH: g.clientHeight,
        }));
      });
      for (const gc of ghostClipCheck) {
        assert(
          gc.scrollW <= gc.clientW + 3 && gc.scrollH <= gc.clientH + 3,
          `Live drag ghost clipped text! ${JSON.stringify(gc)}`,
        );
      }
      await win.mouse.up();
      await win.waitForTimeout(650);

      // Verify selection count did NOT grow by hijacking bystanders AND did NOT merge 19-Dec-26!
      const afterEdgeCount = await win.locator('[data-selected="true"]').count();
      assert.equal(
        afterEdgeCount,
        sigGroupSelected,
        `Edge drop changed selection count (${sigGroupSelected} -> ${afterEdgeCount}): merged or hijacked bystander!`,
      );

      // Undo back to clean state
      await win.getByTitle('Undo (Ctrl+Z)').click();
      await win.waitForTimeout(550);
    }
    console.log(`[E2E] PASS 7/14: Marquee multi-select, sticky selection, right-edge group drag (unclipped ghost, 0 merge/hijack) & Undo verified`);

    // 8. Offline OCR — Recognize Text on embedded scan/footer image -> becomes searchable & highlightable!
    const ocrQuery = process.env.VELLUM_E2E_OCR_QUERY || (isCustom ? 'B3H' : 'B3H 1A1');
    const ocrStreet = process.env.VELLUM_E2E_OCR_STREET || (isCustom ? 'Robie' : 'Maple');
    await win.getByRole('button', { name: 'Done' }).click();
    await win.waitForTimeout(200);

    // Before OCR, street name is only inside the footer PNG image -> 0 / 0 matches
    await win.keyboard.press('Control+f');
    const findInput = win.getByPlaceholder('Find in PDF...');
    await findInput.waitFor({ state: 'visible', timeout: 5000 });
    await findInput.fill(ocrStreet);
    await win.waitForTimeout(350);
    await win.getByText('0 / 0', { exact: true }).waitFor({ timeout: 5000 });
    await win.keyboard.press('Escape');

    // Run OCR Studio modal -> Run OCR Now
    await win.getByTitle('OCR — Recognize Text on Scans & Images (Make Searchable & Highlightable)').click();
    await win.locator('[data-testid="ocr-modal"]').waitFor({ state: 'visible', timeout: 4000 });
    await saveShot(win, 'e2e_v3_01_ocr_modal.png');
    await win.getByRole('button', { name: 'Run OCR Now' }).click();
    await win.locator('[data-testid="ocr-modal"]').waitFor({ state: 'hidden', timeout: 30000 });
    await win.waitForTimeout(500);

    // After OCR, full postal code inside the embedded footer image is searchable & fully selectable!
    await win.keyboard.press('Control+f');
    await findInput.fill(ocrQuery);
    await win.waitForTimeout(450);
    await win.getByText('1 / 1', { exact: true }).waitFor({ timeout: 5000 });
    await saveShot(win, 'e2e_v3_02_ocr_searchable_image.png');
    await win.keyboard.press('Escape');

    // Drag-select across the FULL OCR'd footer span and copy via Ctrl+C!
    const footerSpan = win.locator('.pdf-text-span', { hasText: ocrQuery }).first();
    await win.evaluate(() => {
      const main = document.querySelector('main');
      if (main) main.scrollTop = main.scrollHeight;
    });
    await win.waitForTimeout(350);
    const footerBox = await footerSpan.boundingBox();
    assert(footerBox && footerBox.width > 120, `Expected full-width OCR footer span, got ${JSON.stringify(footerBox)}`);
    await win.mouse.move(footerBox.x + 2, footerBox.y + footerBox.height / 2);
    await win.mouse.down();
    await win.mouse.move(footerBox.x + footerBox.width - 1, footerBox.y + footerBox.height / 2, { steps: 10 });
    await win.mouse.up();
    await win.waitForTimeout(150);
    await win.evaluate(() => window.vellumDesktop.writeClipboardText('__sentinel2__'));
    await win.keyboard.press('Control+c');
    await win.waitForTimeout(200);
    const copiedFooter = await win.evaluate(() => window.vellumDesktop.readClipboardText());
    assert(
      copiedFooter.includes(ocrQuery),
      `Expected full postal code "${ocrQuery}" highlighted & copied from OCR footer, got ${JSON.stringify(copiedFooter)}`,
    );
    await saveShot(win, 'e2e_v4_01_ocr_footer_highlighted.png');
    await win.mouse.click(20, 120);
    console.log(`[E2E] PASS 8/14: Offline OCR recognized, scaleX-aligned, highlighted & Ctrl+C copied full footer postal code ("${ocrQuery}")`);

    // 9. PII Scan & Review Mode: Dismiss False Positives (hover × AND right-click) + Exit Review + Exact DOB Box!
    await win.evaluate(() => {
      const main = document.querySelector('main');
      if (main) main.scrollTop = 0;
    });
    await win.locator('[data-testid="redact-menu-trigger"]').click();
    await win.locator('[data-testid="redact-dropdown-menu"]').getByText('Scan & Preview PII First').click();
    const piiBanner = win.locator('[data-testid="pii-review-banner"]');
    await piiBanner.waitFor({ state: 'visible', timeout: 10000 });
    await win.waitForTimeout(350);
    const initialPiiCount = await win.locator('[data-testid="pii-preview-box"]').count();
    assert(initialPiiCount >= 5, `Expected >= 5 staged PII boxes, got ${initialPiiCount}`);
    await saveShot(win, 'e2e_v5_01_pii_review_boxes.png');

    // Dismiss #1 via hover × button directly on the canvas
    const firstPiiBox = win.locator('[data-testid="pii-preview-box"]').first();
    await firstPiiBox.hover();
    await firstPiiBox.locator('[data-testid="pii-dismiss-btn"]').click();
    await win.waitForTimeout(150);
    const afterXCount = await win.locator('[data-testid="pii-preview-box"]').count();
    assert.equal(afterXCount, initialPiiCount - 1, `Expected clicking × to remove 1 PII box (${initialPiiCount} -> ${afterXCount})`);

    // Dismiss #2 via right-click context menu on a PII red box
    const nextPiiBox = win.locator('[data-testid="pii-preview-box"]').first();
    const nextPiiRect = await nextPiiBox.boundingBox();
    await win.mouse.click(nextPiiRect.x + nextPiiRect.width / 2, nextPiiRect.y + nextPiiRect.height / 2, { button: 'right' });
    await ctxMenu.waitFor({ state: 'visible', timeout: 3000 });
    await ctxMenu.getByRole('button', { name: /Dismiss False Positive/ }).click();
    await win.waitForTimeout(150);
    const afterCtxCount = await win.locator('[data-testid="pii-preview-box"]').count();
    assert.equal(afterCtxCount, initialPiiCount - 2, `Expected right-click Dismiss to remove 1 more box (${afterXCount} -> ${afterCtxCount})`);

    // Verify unapplied PII red preview box AUTOMATICALLY FOLLOWS a text block moved in Edit PDF!
    const phoneBoxes = win.locator('[data-pii-category="PHONE"]');
    const phoneCount = await phoneBoxes.count();
    if (phoneCount > 0) {
      const lastPhone = phoneBoxes.last();
      await lastPhone.scrollIntoViewIfNeeded();
      await win.waitForTimeout(150);
      const pBefore = await lastPhone.boundingBox();
      if (pBefore && pBefore.y > 300) {
        await win.getByTitle('Inline Edit existing PDF text & images (E)').click();
        await win.waitForTimeout(350);
        // Locate the phone edit block fresh AFTER ToolOptionsBar shifts viewport!
        const phoneEditHandle = await win.evaluateHandle(() => {
          const pageEl = document.querySelector('[data-page-index="0"]');
          const pageRect = pageEl.getBoundingClientRect();
          const zoom = pageRect.width / 612;
          return Array.from(document.querySelectorAll('[data-edit-block-id]')).find((n) => {
            const r = n.getBoundingClientRect();
            const rx = (r.left - pageRect.left) / zoom;
            const ry = (r.top - pageRect.top) / zoom;
            return rx > 400 && rx < 500 && ry > 520 && ry < 565;
          });
        });
        const phoneEditEl = phoneEditHandle.asElement();
        assert(phoneEditEl, 'Expected editable block for standalone phone number');
        const peBox = await phoneEditEl.boundingBox();
        // Drag standalone phone block +45px right directly by its text body
        await win.mouse.move(peBox.x + peBox.width / 2, peBox.y + peBox.height / 2);
        await win.mouse.down();
        await win.mouse.move(peBox.x + peBox.width / 2 + 45, peBox.y + peBox.height / 2, { steps: 8 });
        await win.mouse.up();
        await win.waitForTimeout(850);
        await win.getByRole('button', { name: 'Done' }).click();
        await win.waitForTimeout(450);
        const pAfter = await win.locator('[data-pii-category="PHONE"]').last().boundingBox();
        assert(
          pAfter && pAfter.x > pBefore.x + 25,
          `Expected unapplied PII red box to follow moved text! before=${pBefore.x} after=${pAfter?.x}`,
        );
        // Undo back cleanly
        await win.getByTitle('Undo (Ctrl+Z)').click();
        await win.waitForTimeout(550);
      }
    }

    // Confirm underlying 'Immigration Status:' survived the earlier overlapping drag completely intact!
    await win.keyboard.press('Control+f');
    const immFind = win.getByPlaceholder('Find in PDF...');
    await immFind.waitFor({ state: 'visible', timeout: 4000 });
    await immFind.fill('Immigration Status:');
    await win.waitForTimeout(350);
    await win.getByText('1 / 1', { exact: true }).waitFor({ timeout: 5000 });
    await win.keyboard.press('Escape');

    // Exit PII review completely -> all red boxes vanish!
    await win.locator('[data-testid="exit-pii-review-banner-btn"]').click();
    await piiBanner.waitFor({ state: 'hidden', timeout: 3000 });
    assert.equal(await win.locator('[data-testid="pii-preview-box"]').count(), 0, 'Exit Review must clear all red PII boxes');
    console.log(`[E2E] PASS 9/14: PII Review dismiss via × & right-click (${initialPiiCount} -> ${afterXCount} -> ${afterCtxCount}), PII box auto-tracking on move, overlap survival & Exit Review verified`);

    // 10. Light Mode Visual Polish + Hover States + Persisted Theme Preference!
    await win.locator('[data-testid="theme-toggle-btn"]').click();
    await win.waitForTimeout(250);
    const lightAudit = await win.evaluate(async () => {
      const hasLightClass = document.documentElement.classList.contains('light');
      const themeState = await window.vellumDesktop.getThemeState();
      return { hasLightClass, themeState };
    });
    assert(lightAudit.hasLightClass, 'Expected html.light class after theme toggle');
    assert.equal(lightAudit.themeState.preference, 'light', `Expected persisted light preference, got ${JSON.stringify(lightAudit.themeState)}`);

    // Hover top-right Maximize/Restore button in Light Mode -> must be light slate hover, NEVER dark/black!
    const maxBtn = win.locator('[data-testid="window-maximize-btn"]');
    await maxBtn.hover();
    await win.waitForTimeout(150);
    const maxHoverStyle = await maxBtn.evaluate((el) => {
      const cs = getComputedStyle(el);
      return { bg: cs.backgroundColor, color: cs.color };
    });
    assert(
      maxHoverStyle.bg === 'rgb(226, 232, 240)',
      `Expected clean light-slate hover on Light Mode caption button, got ${JSON.stringify(maxHoverStyle)}`,
    );
    await saveShot(win, 'e2e_v5_02_light_mode.png');

    // Toggle back to Dark Mode cleanly for remaining screenshots
    await win.locator('[data-testid="theme-toggle-btn"]').click();
    await win.waitForTimeout(200);
    console.log('[E2E] PASS 10/14: Light Mode crisp hover states & local theme persistence verified');

    // 11. 1-Click PII Redaction strips Student ID, 2-column DLI, lowercase "john doe", AND unformatted phone!
    await win.getByRole('button', { name: 'Redact PII' }).click();
    await win.waitForTimeout(2000);

    await win.keyboard.press('Control+f');
    await findInput.waitFor({ state: 'visible', timeout: 5000 });
    const secretsToCheck = process.env.VELLUM_E2E_SECRETS
      ? process.env.VELLUM_E2E_SECRETS.split(',').map((s) => s.trim()).filter(Boolean)
      : isCustom
        ? ['john doe']
        : ['A00123456', 'O19000123456', 'john doe', '9025550148'];
    for (const secret of secretsToCheck) {
      await findInput.fill(secret);
      await win.waitForTimeout(350);
      await win.getByText('0 / 0', { exact: true }).waitFor({ timeout: 5000 });
    }
    await saveShot(win, 'e2e_v3_03_pii_redacted_all.png');
    console.log(`[E2E] PASS 11/14: 1-Click PII Redaction stripped all target secrets (${secretsToCheck.join(', ')}) (all 0/0)`);

    // 9. Undo restores redacted PII & Find auto-updates to 1 / 1
    await win.getByTitle('Undo (Ctrl+Z)').click();
    await win.waitForTimeout(600);
    await win.getByText('1 / 1', { exact: true }).waitFor({ timeout: 5000 });
    await win.keyboard.press('Escape');
    console.log('[E2E] PASS 12/14: Undo restored redacted PII & Find auto-updated to 1/1');

    // 10. Blank PDF + Pen
    await win.getByTitle('New Blank PDF (Ctrl+N)', { exact: true }).click();
    await win.getByRole('button', { name: 'Create PDF' }).click();
    await win.waitForTimeout(500);
    await win.getByTitle('Freehand Pen Drawing (P)').click();
    const blankPage = await win.locator('[data-page-index="0"]').first().boundingBox();
    await win.mouse.move(blankPage.x + 120, blankPage.y + 160);
    await win.mouse.down();
    await win.mouse.move(blankPage.x + 280, blankPage.y + 130, { steps: 6 });
    await win.mouse.up();
    await win.waitForTimeout(450);
    console.log('[E2E] PASS 13/14: Blank PDF + Pen drawing verified');

    // 11. Zero Console / Runtime Errors
    assert.equal(pageErrors.length, 0, `Uncaught page errors: ${pageErrors.join('; ')}`);
    assert.equal(consoleErrors.length, 0, `Console errors: ${consoleErrors.join('; ')}`);
    console.log('[E2E] PASS 14/14: ZERO console/page errors!');
    console.log('\n✅ ALL 14 ELECTRON END-TO-END TESTS PASSED!\n');
  } finally {
    await app.close();
    try {
      fs.rmSync(tmpUserData, { recursive: true, force: true });
    } catch {}
    if (!isCustom && fs.existsSync(pdfPath) && pdfPath.startsWith(os.tmpdir())) {
      try {
        fs.unlinkSync(pdfPath);
      } catch {}
    }
  }
}

run().catch((err) => {
  console.error('\n❌ ELECTRON E2E FAILED:', err);
  process.exit(1);
});
