import { describe, test } from 'node:test'
import assert from 'node:assert/strict'

import { checkOtp, createOtp, nextStatus, progressOf, verifyIdentity } from '../src/lib/claims.ts'
import { insurers, marketTotal } from '../src/data/reference.ts'

const star = {
  insurerCode: 'STAR',
  policyNo: 'SH/2024/0088231',
  name: 'Ananya Sharma',
  dateOfBirth: '1991-04-18',
  mobile: '9820014477',
}

describe('identity match', () => {
  test('accepts the correct record', () => {
    const result = verifyIdentity(star)
    assert.equal(result.ok, true)
    if (result.ok) assert.equal(result.policy.policyNo, 'SH/2024/0088231')
  })

  test('ignores letter case and stray spaces in the name', () => {
    assert.equal(verifyIdentity({ ...star, name: '  ananya   sharma ' }).ok, true)
  })

  test('rejects a wrong date of birth', () => {
    const result = verifyIdentity({ ...star, dateOfBirth: '1991-04-19' })
    assert.equal(result.ok, false)
  })

  test('rejects a wrong mobile number', () => {
    const result = verifyIdentity({ ...star, mobile: '9820014478' })
    assert.equal(result.ok, false)
  })

  test('rejects a policy number from another insurer', () => {
    const result = verifyIdentity({ ...star, insurerCode: 'HDFC' })
    assert.equal(result.ok, false)
  })

  test('rejects a missing policy number', () => {
    assert.equal(verifyIdentity({ ...star, policyNo: 'SH/0000/000' }).ok, false)
  })
})

describe('one-time code', () => {
  test('accepts the issued code once', () => {
    const otp = createOtp()
    assert.equal(checkOtp(otp, otp.code).ok, true)
  })

  test('rejects a wrong code', () => {
    const otp = createOtp()
    const wrong = otp.code === '000000' ? '111111' : '000000'
    assert.equal(checkOtp(otp, wrong).ok, false)
  })

  test('rejects an expired code', () => {
    const otp = createOtp(1000)
    assert.equal(checkOtp(otp, otp.code, otp.issuedAt + 2000).ok, false)
  })

  test('stops after three wrong tries', () => {
    const otp = { ...createOtp(), attempts: 3 }
    assert.equal(checkOtp(otp, otp.code).ok, false)
  })
})

describe('status flow', () => {
  test('moves one stage at a time and stops at settled', () => {
    assert.equal(nextStatus('submitted'), 'verifying')
    assert.equal(nextStatus('approved'), 'settled')
    assert.equal(nextStatus('settled'), null)
    assert.equal(nextStatus('rejected'), null)
  })

  test('rejected never shows full progress', () => {
    assert.ok(progressOf('rejected') < 1)
  })
})

describe('reference data', () => {
  test('holds all 31 insurers and the workbook total', () => {
    assert.equal(insurers.length, 31)
    const sum = insurers.reduce((total, insurer) => total + insurer.premiumLakh, 0)
    assert.equal(Math.round(sum), Math.round(marketTotal.premiumLakh))
  })
})
