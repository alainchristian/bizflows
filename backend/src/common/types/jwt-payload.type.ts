export interface JwtPayload {
  sub: string;
  email: string;
  /** User token_version at issuance; undefined in pre-migration tokens counts as 0. */
  tv?: number;
}
