ALTER TABLE "VacationMessage" ADD COLUMN "kind" TEXT NOT NULL DEFAULT 'TEXT';
INSERT INTO "VacationMessage" ("id", "employeeId", "year", "fromOwner", "kind", "text", "seen", "createdAt")
SELECT gen_random_uuid()::text, p."employeeId", p."year", false, 'PENDING', 'Tenía vacaciones pendientes de revisar.', false, MAX(p."updatedAt")
FROM "VacationPeriod" p JOIN "Employee" e ON e."id" = p."employeeId"
WHERE p."status" IN ('SENT', 'CANCEL') AND e."active" = true
GROUP BY p."employeeId", p."year";
