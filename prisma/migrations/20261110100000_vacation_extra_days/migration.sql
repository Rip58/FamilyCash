-- Vacaciones: días extra que dice RRHH, con historial, sumados al workDays de la campaña.
CREATE TABLE "VacationExtraDays" (
    "id" TEXT NOT NULL,
    "employeeId" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "days" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "VacationExtraDays_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "VacationExtraDays_employeeId_year_idx" ON "VacationExtraDays"("employeeId", "year");
ALTER TABLE "VacationExtraDays" ADD CONSTRAINT "VacationExtraDays_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE CASCADE ON UPDATE CASCADE;
