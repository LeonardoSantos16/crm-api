import { z } from "zod";
import {
  createDocument,
  type ZodOpenApiOperationObject,
  type ZodOpenApiResponsesObject,
} from "zod-openapi";
import { toLocalDate } from "../domain/dates.ts";
import {
  commentSchema,
  createSchema,
  followUpSchema,
  listSchema,
  loseSchema,
  moveSchema,
  snoozeSchema,
  updateSchema,
} from "../schemas/opportunity.schemas.ts";
import {
  errorResponse,
  healthResponse,
  opportunityBoardResponse,
  opportunityDetailResponse,
  userListResponse,
} from "../schemas/response.schemas.ts";

const ERRORS = {
  400: "VALIDATION_ERROR or INVALID_JSON",
  401: "UNAUTHENTICATED: X-User-Id is missing or unknown",
  403: "FORBIDDEN",
  404: "NOT_FOUND: opportunity does not exist or is not visible to the user",
  409: "FINAL_STAGE, INVALID_TRANSITION or STAGE_CONFLICT",
  422: "MISSING_VALUE_OR_ITEMS",
} as const;

type ErrorStatus = keyof typeof ERRORS;

const json = (schema: z.ZodType) => ({
  "application/json": { schema },
});

const ok = (description: string, schema: z.ZodType, status = "200") => ({
  [status]: { description, content: json(schema) },
});

const errors = (...statuses: ErrorStatus[]): ZodOpenApiResponsesObject =>
  Object.fromEntries(
    statuses.map((status) => [
      String(status),
      { description: ERRORS[status], content: json(errorResponse) },
    ]),
  );

const detail = (description: string) =>
  ok(description, opportunityDetailResponse);

const opportunityId = z.object({
  id: z.int().positive().meta({ description: "Opportunity id" }),
});

const body = (schema: z.ZodType) => ({ content: json(schema) });

const opportunityAction = (
  summary: string,
  schema: z.ZodType,
  ...statuses: ErrorStatus[]
): ZodOpenApiOperationObject => ({
  tags: ["Opportunities"],
  summary,
  security: [{ userId: [] }],
  requestParams: { path: opportunityId },
  requestBody: body(schema),
  responses: {
    ...detail("Updated opportunity detail"),
    ...errors(400, 401, 404, ...statuses),
  },
});

const placeholderToday = toLocalDate(new Date(0));

export function createOpenApiDocument() {
  return createDocument({
    openapi: "3.1.0",
    info: {
      title: "CRM API",
      version: "1.0.0",
      description:
        "Sales pipeline API. Every /api/opportunities route requires the X-User-Id header. Every response carries the X-Today header with the reference date in YYYY-MM-DD.",
    },
    tags: [{ name: "Health" }, { name: "Users" }, { name: "Opportunities" }],
    components: {
      securitySchemes: {
        userId: { type: "apiKey", in: "header", name: "X-User-Id" },
      },
    },
    paths: {
      "/health": {
        get: {
          tags: ["Health"],
          summary: "Check API and database health",
          responses: {
            ...ok("Database reachable", healthResponse),
            ...ok("Database unreachable", healthResponse, "503"),
          },
        },
      },
      "/api/users": {
        get: {
          tags: ["Users"],
          summary: "List users",
          responses: ok("Users", userListResponse),
        },
      },
      "/api/opportunities": {
        get: {
          tags: ["Opportunities"],
          summary: "List the board of opportunities visible to the user",
          security: [{ userId: [] }],
          requestParams: { query: listSchema },
          responses: {
            ...ok("Board", opportunityBoardResponse),
            ...errors(400, 401),
          },
        },
        post: {
          tags: ["Opportunities"],
          summary: "Create an opportunity",
          security: [{ userId: [] }],
          requestBody: body(createSchema),
          responses: {
            ...ok("Created opportunity", opportunityDetailResponse, "201"),
            ...errors(400, 401, 403),
          },
        },
      },
      "/api/opportunities/{id}": {
        get: {
          tags: ["Opportunities"],
          summary: "Get an opportunity with its timeline",
          security: [{ userId: [] }],
          requestParams: { path: opportunityId },
          responses: {
            ...detail("Opportunity detail"),
            ...errors(401, 404),
          },
        },
        patch: opportunityAction(
          "Update opportunity fields",
          updateSchema,
          409,
          422,
        ),
      },
      "/api/opportunities/{id}/move": {
        post: opportunityAction(
          "Move the opportunity to another stage",
          moveSchema,
          409,
          422,
        ),
      },
      "/api/opportunities/{id}/lose": {
        post: opportunityAction(
          "Mark the opportunity as lost",
          loseSchema,
          409,
        ),
      },
      "/api/opportunities/{id}/follow-up": {
        post: opportunityAction(
          "Register a follow-up; nextDate must be after today and within 30 days",
          followUpSchema(placeholderToday),
          409,
        ),
      },
      "/api/opportunities/{id}/snooze": {
        post: opportunityAction(
          "Snooze the opportunity; until must be after today and within 30 days",
          snoozeSchema(placeholderToday),
          409,
        ),
      },
      "/api/opportunities/{id}/comments": {
        post: opportunityAction("Add a comment", commentSchema),
      },
    },
  });
}
