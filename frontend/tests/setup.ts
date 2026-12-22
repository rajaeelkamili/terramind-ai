import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterEach } from 'vitest'

// Jenkins shares its PC with the cluster: a slow render must not read as a broken page.
configure({ asyncUtilTimeout: 10_000 })

afterEach(() => cleanup())

// jsdom lacks these browser APIs used by charts and maps.
class RO { observe() {} unobserve() {} disconnect() {} }
;(globalThis as any).ResizeObserver ??= RO
;(window as any).matchMedia ??= () => ({ matches: false, addListener() {}, removeListener() {}, addEventListener() {}, removeEventListener() {} })
