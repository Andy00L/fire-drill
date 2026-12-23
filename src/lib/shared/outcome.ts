export type Success<Value> = { ok: true; value: Value };
export type Failure<Reason extends string> = { ok: false; reason: Reason; detail: string };
export type Outcome<Value, Reason extends string> = Success<Value> | Failure<Reason>;

export const succeed = <Value>(value: Value): Success<Value> => ({ ok: true, value });

export const fail = <Reason extends string>(reason: Reason, detail: string): Failure<Reason> => ({
  ok: false,
  reason,
  detail,
});

export const describeError = (error: unknown) => (error instanceof Error ? error.message : String(error));
