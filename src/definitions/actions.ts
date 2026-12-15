export type TActionErrorKind =
  | "invalid_input"
  | "invalid_response"
  | "data_source_failure"
  | "missing_configuration";

export interface TActionError {
  kind: TActionErrorKind;
  operation: "fetchAdhkarByTypeV2" | "searchAdhkarHybrid";
  message: string;
}

export type TActionResult<T> =
  | { ok: true; data: T }
  | { ok: false; error: TActionError };

