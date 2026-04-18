import { TokenHelper } from '../src/modules/auth/helpers/token.helper'
import { User } from '../src/types'

const mockUser: User = {
  id: 1,
  email: 'test@smartcart.cl',
  name: 'Test User',
  zone_id: 1,
  google_id: null,
  avatar_url: null,
  auth_provider: 'local',
  created_at: new Date(),
}

describe('TokenHelper', () => {
  it('signs and verifies access token', () => {
    const token = TokenHelper.signAccess(mockUser)
    expect(token).toBeTruthy()
    const payload = TokenHelper.verifyAccess(token)
    expect(payload.sub).toBe(mockUser.id)
    expect(payload.email).toBe(mockUser.email)
  })

  it('signs and verifies refresh token', () => {
    const token = TokenHelper.signRefresh(mockUser)
    expect(token).toBeTruthy()
    const payload = TokenHelper.verifyRefresh(token)
    expect(payload.sub).toBe(mockUser.id)
  })

  it('signBoth returns both tokens', () => {
    const { accessToken, refreshToken } = TokenHelper.signBoth(mockUser)
    expect(accessToken).toBeTruthy()
    expect(refreshToken).toBeTruthy()
    expect(accessToken).not.toBe(refreshToken)
  })

  it('hashes tokens consistently', () => {
    const h1 = TokenHelper.hashToken('test-token')
    const h2 = TokenHelper.hashToken('test-token')
    expect(h1).toBe(h2)
    expect(h1).toHaveLength(64) // SHA-256 hex
  })
})
