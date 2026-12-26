-- CreateTable
CREATE TABLE "shopify_sync" (
    "projectId" TEXT NOT NULL,
    "shop" TEXT NOT NULL,
    "syncedAt" TIMESTAMP(3) NOT NULL,
    "reconciledAt" TIMESTAMP(3) NOT NULL,
    "openCheckouts" INTEGER NOT NULL,

    CONSTRAINT "shopify_sync_pkey" PRIMARY KEY ("projectId")
);

-- CreateTable
CREATE TABLE "shopify_orders" (
    "projectId" TEXT NOT NULL,
    "orderId" TEXT NOT NULL,
    "buyerHash" TEXT,
    "placedAt" TIMESTAMP(3) NOT NULL,
    "modifiedAt" TIMESTAMP(3) NOT NULL,
    "paid" BOOLEAN NOT NULL,
    "cancelled" BOOLEAN NOT NULL,
    "receivedCents" BIGINT NOT NULL,
    "refundedCents" BIGINT NOT NULL,

    CONSTRAINT "shopify_orders_pkey" PRIMARY KEY ("projectId","orderId")
);

-- CreateTable
CREATE TABLE "shopify_links" (
    "id" TEXT NOT NULL,
    "emailId" TEXT NOT NULL,
    "buyerHash" TEXT NOT NULL,
    "destination" TEXT NOT NULL,

    CONSTRAINT "shopify_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "shopify_clicks" (
    "id" TEXT NOT NULL,
    "projectId" TEXT NOT NULL,
    "emailId" TEXT NOT NULL,
    "buyerHash" TEXT NOT NULL,
    "clickedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "shopify_clicks_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "shopify_orders_projectId_placedAt_idx" ON "shopify_orders"("projectId", "placedAt");

-- CreateIndex
CREATE INDEX "shopify_links_emailId_idx" ON "shopify_links"("emailId");

-- CreateIndex
CREATE INDEX "shopify_clicks_projectId_buyerHash_clickedAt_idx" ON "shopify_clicks"("projectId", "buyerHash", "clickedAt");

-- AddForeignKey
ALTER TABLE "shopify_sync" ADD CONSTRAINT "shopify_sync_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shopify_orders" ADD CONSTRAINT "shopify_orders_projectId_fkey" FOREIGN KEY ("projectId") REFERENCES "projects"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shopify_links" ADD CONSTRAINT "shopify_links_emailId_fkey" FOREIGN KEY ("emailId") REFERENCES "emails"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "shopify_clicks" ADD CONSTRAINT "shopify_clicks_emailId_fkey" FOREIGN KEY ("emailId") REFERENCES "emails"("id") ON DELETE CASCADE ON UPDATE CASCADE;
