export { createPasswordService, passwordService } from './password.service.js';
export { createAccessTokenService, accessTokenService } from './accessToken.service.js';
export {
  createAccessAuthenticator,
  accessAuthenticator,
  type AccessAuthContext,
  type AccessAuthenticator,
  type AccessAuthenticatorDependencies,
  type AuthenticatedSessionContext,
} from './accessAuthenticator.js';
export { issueCsrfToken, verifyCsrfToken, resolveRequestOrigin } from './csrf.service.js';
export {
  OPAQUE_TOKEN_BYTES,
  clampTokenExpiryToSession,
  generateOpaqueToken,
  hashOpaqueToken,
  type GeneratedOpaqueToken,
} from './opaqueToken.service.js';
export {
  createSessionService,
  sessionService,
  type CreateSessionParams,
  type LogoutAllParams,
  type LogoutParams,
  type RevokeIndividualSessionParams,
  type SessionService,
  type SessionSummaryDto,
} from './session.service.js';
export {
  createRefreshTokenService,
  refreshTokenService,
  type RefreshTokenService,
  type RotateRefreshTokenInput,
  type RotateRefreshTokenResult,
} from './refreshToken.service.js';
export {
  createAuthService,
  authService,
  type AuthService,
  type LoginInput,
  type LoginResult,
} from './auth.service.js';
export { createAuthController, authController } from './auth.controller.js';
export { createAuthRoutes, authRoutes, type AuthRoutesDependencies } from './auth.routes.js';
export { loginValidation, sessionIdParamValidation } from './auth.validation.js';
export * from './repositories/index.js';
export type {
  AccessTokenClaims,
  AccessTokenServiceContract,
  Argon2Params,
  IssueAccessTokenInput,
  IssuedAccessToken,
  PasswordPolicy,
  PasswordServiceContract,
  RefreshTokenLifecyclePort,
  SessionLifecyclePort,
  SessionRecord,
} from './auth.types.js';
