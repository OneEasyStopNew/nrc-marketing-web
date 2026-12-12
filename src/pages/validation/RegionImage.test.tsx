// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { RegionImage, RegionList, regionMarks } from './RegionImage';
import type { Finding } from '@/api/validations';

/**
 * 9 Dec 2026 (Prabhu's go-live plan, Firoz's spec): a finding's image_region is drawn as a box
 * over the checked image on the results page. Regions are fractions (0..1) of the stored image's
 * width and height from its top-left corner. OCR regions get a solid line; a vision model's
 * estimate gets a dashed one, because it is approximate. The stored image is never changed.
 */

afterEach(cleanup);

const SRC = 'data:image/gif;base64,R0lGODlhAQABAAAAACw=';

const finding = (over: Partial<Finding>): Finding => ({
  rule_id: 'SIM-POLICY-4', rule_version: 1, severity: 'minor', explanation: 'Simulation finding.',
  source: { source_id: 'SIM-SOURCE', clause: 'Sim 4.2', excerpt: null }, text_span: null,
  image_region: null, region_source: null, offending_excerpt: null, suggested_correction: null,
  needs_human_decision: false, ...over,
});

describe('regionMarks', () => {
  it('numbers only the findings that point to an area, in order', () => {
    const marks = regionMarks([
      finding({ rule_id: 'SIM-A', image_region: { x: 0.1, y: 0.05, width: 0.3, height: 0.08 }, region_source: 'ocr' }),
      finding({ rule_id: 'SIM-B' }),
      finding({ rule_id: 'SIM-C', image_region: { x: 0.5, y: 0.5, width: 0.2, height: 0.2 }, region_source: 'model_estimate' }),
    ]);
    expect(marks.map((m) => [m.n, m.ruleId, m.estimated])).toEqual([[1, 'SIM-A', false], [2, 'SIM-C', true]]);
  });

  it('treats a region with no source as exact, the way its label does', () => {
    const [m] = regionMarks([finding({ image_region: { x: 0, y: 0, width: 1, height: 1 }, region_source: null })]);
    expect(m.estimated).toBe(false);
  });
});

describe('RegionImage', () => {
  const draw = (findings: Finding[]) => render(
    <RegionImage src={SRC} alt="The visual that was checked" widthPx={1080} heightPx={1080} marks={regionMarks(findings)} />,
  );

  it('places the box at the fractions times the image size, from the top-left corner', () => {
    draw([finding({ image_region: { x: 0.1, y: 0.05, width: 0.3, height: 0.08 }, region_source: 'ocr' })]);
    const box = document.querySelector('[data-region="1"] rect[data-part="box"]')!;
    expect(box.getAttribute('x')).toBe('108');
    expect(box.getAttribute('y')).toBe('54');
    expect(box.getAttribute('width')).toBe('324');
    expect(box.getAttribute('height')).toBe('86.4');
  });

  it('draws an OCR area with a solid line and a model estimate with a dashed one', () => {
    draw([
      finding({ image_region: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, region_source: 'ocr' }),
      finding({ image_region: { x: 0.5, y: 0.5, width: 0.2, height: 0.2 }, region_source: 'model_estimate' }),
    ]);
    expect(document.querySelector('[data-region="1"] rect[data-part="box"]')!.getAttribute('stroke-dasharray')).toBeNull();
    expect(document.querySelector('[data-region="2"] rect[data-part="box"]')!.getAttribute('stroke-dasharray')).toBeTruthy();
  });

  it('shows each box number, matching the list under the image', () => {
    draw([
      finding({ image_region: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, region_source: 'ocr' }),
      finding({ image_region: { x: 0.5, y: 0.5, width: 0.2, height: 0.2 }, region_source: 'ocr' }),
    ]);
    expect(document.querySelector('[data-region="2"] text')!.textContent).toBe('2');
  });

  it('draws the stored image itself, unchanged, under the boxes', () => {
    draw([finding({ image_region: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, region_source: 'ocr' })]);
    const image = document.querySelector('svg image')!;
    expect(image.getAttribute('href')).toBe(SRC);
    expect(image.getAttribute('width')).toBe('1080');
    expect(image.getAttribute('height')).toBe('1080');
  });

  it('names the picture and how many areas are marked, for screen readers', () => {
    draw([
      finding({ image_region: { x: 0.1, y: 0.1, width: 0.2, height: 0.2 }, region_source: 'ocr' }),
      finding({ image_region: { x: 0.5, y: 0.5, width: 0.2, height: 0.2 }, region_source: 'model_estimate' }),
    ]);
    expect(screen.getByRole('img', { name: 'The visual that was checked, with 2 marked areas listed below' })).toBeTruthy();
  });

  it('draws nothing over the picture when no finding points to an area', () => {
    draw([finding({})]);
    expect(document.querySelector('[data-region]')).toBeNull();
    expect(screen.getByRole('img', { name: 'The visual that was checked' })).toBeTruthy();
  });

  it('keeps a box that runs past the edge inside the picture', () => {
    draw([finding({ image_region: { x: 0.9, y: 0.95, width: 0.3, height: 0.2 }, region_source: 'ocr' })]);
    const box = document.querySelector('[data-region="1"] rect[data-part="box"]')!;
    expect(Number(box.getAttribute('x')) + Number(box.getAttribute('width'))).toBeLessThanOrEqual(1080);
    expect(Number(box.getAttribute('y')) + Number(box.getAttribute('height'))).toBeLessThanOrEqual(1080);
  });
});

describe('RegionList (the words under the image)', () => {
  it('starts each line with the box number and the rule, and says when the area is an estimate', () => {
    render(<RegionList marks={regionMarks([
      finding({ rule_id: 'SIM-A', image_region: { x: 0.1, y: 0.05, width: 0.3, height: 0.08 }, region_source: 'ocr' }),
      finding({ rule_id: 'SIM-C', image_region: { x: 0.5, y: 0.5, width: 0.2, height: 0.2 }, region_source: 'model_estimate' }),
    ])} />);
    const items = screen.getAllByRole('listitem').map((li) => li.textContent);
    expect(items[0]).toMatch(/^Box 1 · SIM-A points to this area: Near the top/);
    expect(items[1]).toMatch(/^Box 2 · SIM-C points to this approximate area \(estimated by the model\): /);
  });
});
