import { z } from "zod";
import { ALERT_STATES } from "../domain/alert.ts";
import { FUNNEL_STAGES } from "../domain/stages.ts";
import { MISSING_FIELDS, MOVE_BLOCK_REASONS } from "../domain/transitions.ts";
import { FollowUpChannel, LossReason } from "../generated/prisma/client.ts";

const calendarDate = z.iso.date();
const dateTime = z.iso.datetime();
const stage = z.enum([...FUNNEL_STAGES, "LOST"]).meta({ id: "Stage" });
const funnelStage = z.enum(FUNNEL_STAGES);
const lossReason = z.enum(LossReason).meta({ id: "LossReason" });
const followUpChannel = z.enum(FollowUpChannel).meta({ id: "FollowUpChannel" });

const refSchema = z
  .strictObject({ id: z.int(), name: z.string() })
  .meta({ id: "Ref" });

const itemSchema = z
  .strictObject({
    id: z.int(),
    description: z.string(),
    quantity: z.int(),
    unitValue: z.number().nullable(),
  })
  .meta({ id: "Item" });

const alertSchema = z
  .strictObject({
    state: z.enum(ALERT_STATES),
    dueDate: calendarDate,
    idleDays: z.int(),
    deadlineDays: z.int(),
    consumedPct: z.number(),
  })
  .meta({ id: "Alert" });

const moveSchema = z
  .discriminatedUnion("allowed", [
    z.strictObject({
      stage: funnelStage,
      allowed: z.literal(true),
      missing: z.array(z.enum(MISSING_FIELDS)).optional(),
    }),
    z.strictObject({
      stage: funnelStage,
      allowed: z.literal(false),
      reason: z.enum(MOVE_BLOCK_REASONS),
    }),
  ])
  .meta({ id: "Move" });

const opportunitySummaryShape = {
  id: z.int(),
  code: z.string(),
  company: refSchema,
  owner: refSchema,
  contactName: z.string().nullable(),
  contactPhone: z.string().nullable(),
  contactEmail: z.string().nullable(),
  estimatedValue: z.number().nullable(),
  items: z.array(itemSchema),
  proposalValidUntil: calendarDate.nullable(),
  eventDate: calendarDate.nullable(),
  stage,
  stageEnteredAt: dateTime,
  lastContactAt: dateTime.nullable(),
  nextFollowUpAt: calendarDate.nullable(),
  snoozedUntil: calendarDate.nullable(),
  snoozeCount: z.int(),
  lossReason: lossReason.nullable(),
  lossDetail: z.string().nullable(),
  alert: alertSchema.nullable(),
  moves: z.array(moveSchema),
};

const timelineBase = { at: dateTime, author: refSchema.nullable() };

const timelineEntrySchema = z
  .discriminatedUnion("type", [
    z.strictObject({ ...timelineBase, type: z.literal("CREATED"), stage }),
    z.strictObject({
      ...timelineBase,
      type: z.literal("STAGE_CHANGE"),
      fromStage: stage,
      toStage: stage,
    }),
    z.strictObject({
      ...timelineBase,
      type: z.literal("LOST"),
      fromStage: stage,
      reason: lossReason.nullable(),
      detail: z.string().nullable(),
    }),
    z.strictObject({
      ...timelineBase,
      type: z.literal("FOLLOW_UP"),
      channel: followUpChannel.nullable(),
      summary: z.string().nullable(),
      nextDate: calendarDate.nullable(),
    }),
    z.strictObject({
      ...timelineBase,
      type: z.literal("SNOOZE"),
      until: calendarDate,
      reason: z.string().nullable(),
    }),
    z.strictObject({
      ...timelineBase,
      type: z.literal("COMMENT"),
      body: z.string(),
    }),
    z.strictObject({
      ...timelineBase,
      type: z.literal("ESCALATED"),
      author: z.null(),
      date: calendarDate,
      cause: z.enum(["SNOOZES", "DEADLINE"]),
    }),
  ])
  .meta({ id: "TimelineEntry" });

export const opportunityDetailResponse = z
  .strictObject({
    ...opportunitySummaryShape,
    timeline: z.array(timelineEntrySchema),
  })
  .meta({ id: "OpportunityDetail" });

export const opportunityBoardResponse = z
  .strictObject({
    opportunities: z.array(
      z
        .strictObject({
          ...opportunitySummaryShape,
          lostFromStage: stage.nullable(),
        })
        .meta({ id: "OpportunityCard" }),
    ),
    needsAttention: z.int(),
  })
  .meta({ id: "OpportunityBoard" });

export const userListResponse = z
  .strictObject({
    users: z.array(
      z
        .strictObject({
          id: z.int(),
          name: z.string(),
          role: z.enum(["SELLER", "MANAGER"]),
          managerId: z.int().nullable(),
        })
        .meta({ id: "User" }),
    ),
  })
  .meta({ id: "UserList" });

export const healthResponse = z
  .strictObject({
    status: z.enum(["ok", "unavailable"]),
    database: z.boolean(),
  })
  .meta({ id: "Health" });

export const errorResponse = z
  .strictObject({
    error: z.strictObject({
      code: z.string(),
      message: z.string(),
      details: z.unknown().optional(),
    }),
  })
  .meta({ id: "Error" });
