import { useCallback, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useFPI } from "fdk-core/utils";

import { useSnackbar } from "../../helper/hooks";
import { ORDER_BY_ID } from "../../queries/checkoutQuery";
import { UPDATE_SHIPMENT_STATUS } from "../../queries/shipmentQuery";

const ORDER_REFETCH_DELAY_MS = 5000;
const noop = () => {};

function delay(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

export default function useOrderPending({
  onOrderRefresh = noop,
  orderData,
  setOrderCancelled = () => {},
} = {}) {
  const fpi = useFPI();
  const { showSnackbar } = useSnackbar();
  const [searchParams, setSearchParams] = useSearchParams();
  const [isCancellingOrder, setIsCancellingOrder] = useState(false);

  const cancelOrder = useCallback(async () => {
    const orderId = orderData?.order_id;
    const shipments = Array.isArray(orderData?.shipments)
      ? orderData.shipments
      : [];
    const shipmentId = shipments[0]?.shipment_id;

    if (!orderId || !shipmentId || shipments.length === 0) {
      showSnackbar("Unable to cancel this order right now", "error");
      throw new Error("Missing order or shipment details for cancellation");
    }

    const payload = {
      order_id: orderId,
      shipmentId,
      updateShipmentStatusRequestInput: {
        force_transition: true,
        statuses: [
          {
            shipments: shipments.map((shipment) => ({
              identifier: shipment.shipment_id,
              products: [],
            })),
            status: "cancelled_customer",
          },
        ],
      },
    };

    setIsCancellingOrder(true);

    try {
      const res = await fpi.executeGQL(UPDATE_SHIPMENT_STATUS, payload);
      const updatedShipments =
        res?.data?.updateShipmentStatus?.statuses?.[0]?.shipments || [];
      const isCancelled =
        updatedShipments.length > 0 &&
        updatedShipments.every((shipment) => shipment?.status === 200);

      if (!isCancelled) {
        throw new Error("Order cancellation did not complete");
      }

      try {
        await delay(ORDER_REFETCH_DELAY_MS);
        const orderRes = await fpi.executeGQL(ORDER_BY_ID, { orderId });
        onOrderRefresh(orderRes?.data?.order || null);
      } catch (error) {
        // Cancellation already succeeded; order refresh is only for sync.
      }

      const nextParams = new URLSearchParams(searchParams);
      nextParams.set("cancelled", "true");
      setSearchParams(nextParams, { replace: true });
      setOrderCancelled(true);
      showSnackbar("Order cancelled", "success");

      return res;
    } catch (error) {
      showSnackbar("Something went wrong while cancelling the order", "error");
      throw error;
    } finally {
      setIsCancellingOrder(false);
    }
  }, [
    fpi,
    onOrderRefresh,
    orderData,
    searchParams,
    setOrderCancelled,
    setSearchParams,
    showSnackbar,
  ]);

  return {
    cancelOrder,
    isCancellingOrder,
  };
}
