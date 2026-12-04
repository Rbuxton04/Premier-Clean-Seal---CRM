-- Phase 3, section 4: optional planning reference lines for crew
-- productivity (metres and bathrooms per man-day). Additive only: two
-- nullable columns, blank by default, no backfill.

-- AlterTable
ALTER TABLE "Organisation" ADD COLUMN     "planBathroomsPerManDay" DECIMAL(8,2),
ADD COLUMN     "planMetresPerManDay" DECIMAL(8,2);

