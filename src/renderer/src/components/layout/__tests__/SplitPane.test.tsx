// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import React from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useUIStore } from '@/store/ui'
import { SplitPane } from '../SplitPane'

const divider = () => screen.getByRole('separator')
const split = () => useUIStore.getState().editorSplit
const freshStore = async () => { vi.resetModules(); return (await import('@/store/ui')).useUIStore.getState() }

beforeEach(() => {
  localStorage.clear()
  useUIStore.setState({ editorLayout: 'stacked', editorSplit: { stacked: 50, side: 50 } })
  render(<SplitPane first={<p>request</p>} second={<p>response</p>} />)
})
afterEach(cleanup)

describe('SplitPane', () => {
  it('moves with the arrow keys of its direction, within limits, and resets', () => {
    fireEvent.keyDown(divider(), { key: 'ArrowRight' })
    expect(split().stacked).toBe(50)
    fireEvent.keyDown(divider(), { key: 'ArrowDown' })
    expect(split().stacked).toBe(55)
    fireEvent.keyDown(divider(), { key: 'End' })
    expect(split().stacked).toBeGreaterThan(80)
    expect(split().stacked).toBeLessThan(100)
    fireEvent.keyDown(divider(), { key: 'Enter' })
    expect(split().stacked).toBe(50)
  })

  it('keeps a separate size for each layout and remembers both', async () => {
    fireEvent.keyDown(divider(), { key: 'ArrowUp' })
    useUIStore.getState().toggleEditorLayout()
    useUIStore.getState().setEditorSplit(30)
    expect(split()).toEqual({ stacked: 45, side: 30 })
    expect(await freshStore()).toMatchObject({ editorLayout: 'side', editorSplit: { stacked: 45, side: 30 } })
  })

  it.each(['null', '{broken', '{"layout":"x","stacked":900,"side":"a"}'])('starts with the defaults when the saved value is %s', async (raw) => {
    localStorage.setItem('postly-editor-layout', raw)
    expect(await freshStore()).toMatchObject({ editorLayout: 'stacked', editorSplit: { stacked: 50, side: 50 } })
  })
})
