// Server functions as plain functions that still run their validator, like the real RPC boundary does.
export function createServerFn() {
  let validate = (data: unknown) => data
  const builder = {
    validator: (v: (data: unknown) => unknown) => {
      validate = v
      return builder
    },
    handler:
      (fn: (ctx: { data: unknown }) => unknown) =>
      async (ctx: { data?: unknown } = {}) =>
        fn({ ...ctx, data: validate(ctx.data) }),
  }
  return builder
}
