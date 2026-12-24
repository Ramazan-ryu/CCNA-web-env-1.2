/** Every error the browser sees is a code it can translate, plus optional params and backend detail. */
export class AppError extends Error {
  constructor(code, status = 400, params = {}, detail = null) { super(code); this.code = code; this.status = status; this.params = params; this.detail = detail; }
  toJSON() { return { code: this.code, params: this.params, detail: this.detail }; }
}
export const fail = (code, status, params, detail) => { throw new AppError(code, status, params, detail); };
