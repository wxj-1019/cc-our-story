/** 后端返回的错误：HTTP 状态码、一句给人看的提示，以及按字段名归类的错误。 */
export class ApiError extends Error {
  readonly status: number;
  readonly fields: Record<string, string>;
  /** 后端回的那份 JSON 原文（如果有）：有的接口要靠它里面的结构化字段区分结果。 */
  readonly data?: unknown;

  constructor(
    status: number,
    message: string,
    fields: Record<string, string> = {},
    data?: unknown,
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.fields = fields;
    this.data = data;
  }
}

/** 请求根本没发出去（断网、超时）时用的状态码，和任何 HTTP 状态码都不冲突。 */
export const NETWORK_ERROR = 0;

/** 错误体读不出来时给的通用提示。 */
export const GENERIC_ERROR_MESSAGE = "服务暂时没有响应，请稍后重试。";
