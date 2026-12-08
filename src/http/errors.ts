import { ZodError } from "zod";

export class HttpError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

export function errorResponse(error: unknown): Response {
  if (error instanceof HttpError) {
    return Response.json({ error: error.message }, { status: error.status });
  }
  if (error instanceof ZodError || error instanceof SyntaxError) {
    return Response.json({ error: "请求格式不正确。" }, { status: 400 });
  }
  console.error(error);
  return Response.json(
    { error: "服务暂不可用，请检查数据库和预览服务配置。" },
    { status: 503 },
  );
}
