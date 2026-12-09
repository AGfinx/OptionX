import { fireEvent, render } from '@testing-library/react';
import { it } from 'vitest';

it('pointerdown clientX probe', () => {
  let captured: any = null;
  const { container } = render(
    <svg
      id="s"
      onPointerDown={(e: any) => {
        captured = { clientX: e.clientX, clientY: e.clientY, pointerId: e.pointerId };
      }}
    />
  );
  const svg = container.querySelector('svg')!;
  fireEvent.pointerDown(svg, { clientX: 300, clientY: 200, pointerId: 1 });
  console.log('PROBE captured:', JSON.stringify(captured));
  expect(true).toBe(true);
});
