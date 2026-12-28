import { runCorrelatedMonteCarlo } from './winProbability'

self.onmessage = (e: MessageEvent) => {
  const { id, params } = e.data
  self.postMessage({ id, result: runCorrelatedMonteCarlo(params) })
}
