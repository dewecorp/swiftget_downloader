'use strict'

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

// Token bucket. rate = bytes per second, 0 = unlimited.
class RateLimiter {
  constructor(rate = 0) {
    this.rate = 0
    this.tokens = 0
    this.last = Date.now()
    this.setRate(rate)
  }

  setRate(rate) {
    this.rate = Number(rate) > 0 ? Number(rate) : 0
    this.tokens = this.rate
    this.last = Date.now()
  }

  async take(n) {
    if (!this.rate) return
    if (n > this.rate) {
      await sleep((n / this.rate) * 1000)
      return
    }
    for (;;) {
      const now = Date.now()
      this.tokens = Math.min(this.rate, this.tokens + ((now - this.last) / 1000) * this.rate)
      this.last = now
      if (this.tokens >= n) {
        this.tokens -= n
        return
      }
      const waitMs = ((n - this.tokens) / this.rate) * 1000
      await sleep(Math.max(15, Math.min(waitMs, 500)))
    }
  }
}

module.exports = RateLimiter
