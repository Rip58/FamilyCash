-- El cierre de nómina ya no es un día configurable: siempre es el último domingo del mes.
ALTER TABLE "PayrollSettings" DROP COLUMN "cutoffDay";
