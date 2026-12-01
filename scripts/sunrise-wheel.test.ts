// wheel.ts: telling a mouse wheel from a trackpad on Sunrise's sky, and how far a notch zooms.
import assert from 'node:assert/strict'
import {test} from 'node:test'
import {createWheelReader, notchStep, notchZoom, notchesMax, wheelNotches, wheelStreamMs, type WheelLike} from '../src/lib/sunrise/wheel.ts'

const wheel = (deltaY: number, more: Partial<WheelLike> = {}): WheelLike => ({deltaX: 0, deltaY, deltaMode: 0, ctrlKey: false, metaKey: false, timeStamp: 0, ...more})

test('a mouse wheel is a notch in every browser it was recorded in', () => {
  // Chrome on Windows and Linux: 100 px a notch (or its scaled size), 120 in wheelDeltaY.
  assert.equal(createWheelReader()(wheel(100, {wheelDeltaY: -120})), 'notch')
  assert.equal(createWheelReader()(wheel(-125, {wheelDeltaY: 120})), 'notch')
  assert.equal(createWheelReader()(wheel(300, {wheelDeltaY: -360})), 'notch')
  // Chrome on a Mac with a plain mouse: a few accelerated pixels, still 120.
  assert.equal(createWheelReader()(wheel(4.000244140625, {wheelDeltaY: -120})), 'notch')
  // Firefox: lines.
  assert.equal(createWheelReader()(wheel(3, {deltaMode: 1})), 'notch')
})

test('a trackpad is a scroll: small steps, a sideways part, or three times its pixels', () => {
  assert.equal(createWheelReader()(wheel(2, {wheelDeltaY: -6})), 'scroll')
  assert.equal(createWheelReader()(wheel(1.25, {wheelDeltaY: -4})), 'scroll')
  assert.equal(createWheelReader()(wheel(0, {deltaX: 14, wheelDeltaY: 0})), 'scroll')
  // 40 px on a Mac trackpad reads 120 in wheelDeltaY, and is not a notch.
  assert.equal(createWheelReader()(wheel(40, {wheelDeltaY: -120})), 'scroll')
  // Firefox's trackpad: pixels and no wheelDeltaY at all.
  assert.equal(createWheelReader()(wheel(17)), 'scroll')
})

test('Ctrl or ⌘ held is a pinch, whatever the device', () => {
  assert.equal(createWheelReader()(wheel(100, {wheelDeltaY: -120, ctrlKey: true})), 'pinch')
  assert.equal(createWheelReader()(wheel(-1.4, {wheelDeltaY: 4, metaKey: true})), 'pinch')
})

test('a movement stays what it started as, so a trackpad glide that passes 120 is not a notch', () => {
  const read = createWheelReader()
  assert.equal(read(wheel(3, {wheelDeltaY: -9, timeStamp: 1000})), 'scroll')
  assert.equal(read(wheel(120, {wheelDeltaY: -360, timeStamp: 1016})), 'scroll')
  assert.equal(read(wheel(80, {wheelDeltaY: -240, timeStamp: 1032})), 'scroll')
  // Once it has stopped, the next event is judged afresh.
  assert.equal(read(wheel(100, {wheelDeltaY: -120, timeStamp: 1032 + wheelStreamMs + 1})), 'notch')
  assert.equal(read(wheel(100, {wheelDeltaY: -120, timeStamp: 1032 + wheelStreamMs + 40})), 'notch')
})

test('what an event says outright wins over the movement it follows', () => {
  const read = createWheelReader()
  assert.equal(read(wheel(100, {wheelDeltaY: -120, timeStamp: 0})), 'notch')
  // Shift and the wheel: the browser turns it sideways, and it moves the camera.
  assert.equal(read(wheel(0, {deltaX: 100, wheelDeltaY: 0, timeStamp: 30})), 'scroll')
  assert.equal(read(wheel(3, {deltaMode: 1, timeStamp: 60})), 'notch')
})

test('a notch zooms by one step, a fast spin by a few, never more than the most', () => {
  assert.equal(wheelNotches(wheel(100, {wheelDeltaY: -120})), 1)
  assert.equal(wheelNotches(wheel(300, {wheelDeltaY: -360})), 3)
  assert.equal(wheelNotches(wheel(2000, {wheelDeltaY: -2400})), notchesMax)
  assert.equal(wheelNotches(wheel(3, {deltaMode: 1})), 1)
  assert.equal(wheelNotches(wheel(9, {deltaMode: 1})), 3)
  assert.equal(wheelNotches(wheel(17)), 1)
})

test('down pulls back, up comes closer, and the same notches back land where they started', () => {
  const out = notchZoom(1, wheel(100, {wheelDeltaY: -120}))
  assert.ok(Math.abs(out - 1 / notchStep) < 1e-12)
  const back = notchZoom(out, wheel(-100, {wheelDeltaY: 120}))
  assert.ok(Math.abs(back - 1) < 1e-12)
  assert.ok(notchZoom(1, wheel(-100, {wheelDeltaY: 120})) > 1)
})
