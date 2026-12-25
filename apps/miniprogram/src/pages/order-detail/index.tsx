import { Image, Input, Text, View } from '@tarojs/components';
import Taro, { useLoad, useRouter } from '@tarojs/taro';
import { useEffect, useState } from 'react';
import { MAX_REFUND_EVIDENCE_IMAGES, formatPrice } from '@supermarket/shared';
import { getErrorMessage, resolveAssetUrl } from '../../api/http';
import {
  cancelOrder,
  confirmOrderReceipt,
  getOrder,
  mockPay,
  requestOrderRefund,
  uploadRefundEvidenceImage,
} from '../../api/shop';
import type { OrderDetail, RefundEvidenceImage } from '../../api/types';
import {
  centsToYuanInput,
  formatCountdown,
  formatDateTime,
  orderStatusLabel,
  parseYuanToCents,
} from '../../utils/format';
import './index.scss';

const REFUND_TYPE_LABELS: Record<string, string> = {
  CUSTOMER_CANCEL: '取消退款',
  AFTER_SALE: '售后退款',
  WEIGHT_DIFFERENCE: '称重退差',
  LATE_PAYMENT: '取消后到账退款',
};

const REFUND_STATUS_LABELS: Record<string, string> = {
  PENDING: '待审核',
  SUCCESS: '退款成功',
  FAILED: '退款失败',
};

const DELIVERY_PROVIDER_LABELS: Record<string, string> = {
  DELIVERY_MOCK: '同城配送（Mock）',
};

const SUBSCRIBE_STATUS_LABELS: Record<string, string> = {
  PENDING: '发送中',
  SENT: '已发送',
  FAILED: '发送失败',
};

const MAX_EVIDENCE_IMAGE_BYTES = 2 * 1024 * 1024;

interface UploadedEvidenceImage {
  objectKey: string;
  url: string;
}

function readFileAsBase64(filePath: string): Promise<string> {
  return new Promise((resolve, reject) => {
    Taro.getFileSystemManager().readFile({
      filePath,
      encoding: 'base64',
      success: (result) => {
        if (typeof result.data === 'string' && result.data.length > 0) {
          resolve(result.data);
        } else {
          reject(new Error('读取图片失败'));
        }
      },
      fail: () => reject(new Error('读取图片失败')),
    });
  });
}

function refundRemainingCents(order: OrderDetail): number {
  const paid = order.totalCents - order.discountCents;
  const committed = order.refundOrders
    .filter((refund) => refund.status === 'PENDING' || refund.status === 'SUCCESS')
    .reduce((sum, refund) => sum + refund.amountCents, 0);
  return Math.max(0, paid - committed);
}

export default function OrderDetailPage() {
  const router = useRouter();
  const orderId = router.params.id ?? '';
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [acting, setActing] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
  const [refundAmountYuan, setRefundAmountYuan] = useState('');
  const [refundReason, setRefundReason] = useState('');
  const [evidenceImages, setEvidenceImages] = useState<UploadedEvidenceImage[]>([]);
  const [uploadingEvidence, setUploadingEvidence] = useState(false);

  function applyLoadedOrder(next: OrderDetail): void {
    setOrder(next);
    setRefundAmountYuan(centsToYuanInput(refundRemainingCents(next)));
  }

  async function load(): Promise<void> {
    setLoading(true);
    setError('');
    try {
      applyLoadedOrder(await getOrder(orderId));
    } catch (err) {
      setError(getErrorMessage(err, '加载订单详情失败'));
    } finally {
      setLoading(false);
    }
  }

  useLoad(() => {
    void load();
  });

  useEffect(() => {
    if (!order || order.status !== 'PENDING_PAYMENT') {
      return;
    }
    setNowMs(Date.now());
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [order?.id, order?.status]);

  async function pay(): Promise<void> {
    if (!order || acting) {
      return;
    }
    setActing(true);
    try {
      await mockPay(order.id);
      await Taro.showToast({ title: '支付成功', icon: 'success' });
      await load();
    } catch (err) {
      void Taro.showToast({ title: getErrorMessage(err, '支付失败'), icon: 'none' });
    } finally {
      setActing(false);
    }
  }

  async function cancel(): Promise<void> {
    if (!order || acting) {
      return;
    }
    const modal = await Taro.showModal({
      title: '取消订单',
      content: '确认取消该订单吗？预占库存和优惠券将自动释放。',
      confirmText: '确认取消',
      cancelText: '再想想',
    });
    if (!modal.confirm) {
      return;
    }
    setActing(true);
    try {
      await cancelOrder(order.id);
      await Taro.showToast({ title: '订单已取消', icon: 'success' });
      await load();
    } catch (err) {
      void Taro.showToast({ title: getErrorMessage(err, '取消失败'), icon: 'none' });
    } finally {
      setActing(false);
    }
  }

  async function cancelAndRefund(): Promise<void> {
    if (!order || acting) {
      return;
    }
    const remaining = refundRemainingCents(order);
    const modal = await Taro.showModal({
      title: '取消并退款',
      content: `确认取消订单并全额退款 ${formatPrice(remaining)} 吗？退款将原路退回。`,
      confirmText: '确认退款',
      cancelText: '再想想',
    });
    if (!modal.confirm) {
      return;
    }
    setActing(true);
    try {
      await requestOrderRefund(order.id, {
        cancelAndRefund: true,
        reason: refundReason.trim() || undefined,
      });
      await Taro.showToast({ title: '退款成功', icon: 'success' });
      await load();
    } catch (err) {
      void Taro.showToast({ title: getErrorMessage(err, '退款失败'), icon: 'none' });
    } finally {
      setActing(false);
    }
  }

  async function confirmReceipt(): Promise<void> {
    if (!order || acting) {
      return;
    }
    const modal = await Taro.showModal({
      title: '确认收货',
      content: '确认已收到商品吗？确认后订单将完成，如有问题可继续申请售后。',
      confirmText: '确认收货',
      cancelText: '再等等',
    });
    if (!modal.confirm) {
      return;
    }
    setActing(true);
    try {
      await confirmOrderReceipt(order.id);
      await Taro.showToast({ title: '已确认收货', icon: 'success' });
      await load();
    } catch (err) {
      void Taro.showToast({ title: getErrorMessage(err, '确认收货失败'), icon: 'none' });
    } finally {
      setActing(false);
    }
  }

  async function chooseEvidenceImages(): Promise<void> {
    if (!order || uploadingEvidence) {
      return;
    }
    const remaining = MAX_REFUND_EVIDENCE_IMAGES - evidenceImages.length;
    if (remaining <= 0) {
      void Taro.showToast({
        title: `最多上传 ${MAX_REFUND_EVIDENCE_IMAGES} 张凭证图片`,
        icon: 'none',
      });
      return;
    }

    let selected: Taro.chooseMedia.SuccessCallbackResult;
    try {
      selected = await Taro.chooseMedia({
        count: remaining,
        mediaType: ['image'],
        sourceType: ['album', 'camera'],
        sizeType: ['compressed'],
      });
    } catch {
      return;
    }
    const files = selected.tempFiles ?? [];
    if (files.length === 0) {
      return;
    }

    setUploadingEvidence(true);
    try {
      const uploaded: UploadedEvidenceImage[] = [];
      for (const file of files) {
        if (file.size && file.size > MAX_EVIDENCE_IMAGE_BYTES) {
          void Taro.showToast({ title: '单张图片不能超过 2MB', icon: 'none' });
          continue;
        }
        const base64 = await readFileAsBase64(file.tempFilePath);
        const result = await uploadRefundEvidenceImage(base64);
        uploaded.push({ objectKey: result.objectKey, url: result.url });
      }
      if (uploaded.length > 0) {
        setEvidenceImages((previous) =>
          [...previous, ...uploaded].slice(0, MAX_REFUND_EVIDENCE_IMAGES),
        );
      }
    } catch (err) {
      void Taro.showToast({ title: getErrorMessage(err, '上传凭证失败'), icon: 'none' });
    } finally {
      setUploadingEvidence(false);
    }
  }

  function removeEvidenceImage(objectKey: string): void {
    setEvidenceImages((previous) => previous.filter((image) => image.objectKey !== objectKey));
  }

  function previewImages(images: Array<{ url: string }>, currentUrl: string): void {
    const urls = images.map((image) => resolveAssetUrl(image.url));
    void Taro.previewImage({
      urls,
      current: resolveAssetUrl(currentUrl),
    });
  }

  async function applyAfterSale(): Promise<void> {
    if (!order || acting || uploadingEvidence) {
      return;
    }
    const amountCents = parseYuanToCents(refundAmountYuan);
    if (amountCents == null) {
      void Taro.showToast({ title: '请输入正确的退款金额', icon: 'none' });
      return;
    }
    const remaining = refundRemainingCents(order);
    if (amountCents > remaining) {
      void Taro.showToast({
        title: `最多可退 ${formatPrice(remaining)}`,
        icon: 'none',
      });
      return;
    }
    if (!refundReason.trim()) {
      void Taro.showToast({ title: '请填写售后原因', icon: 'none' });
      return;
    }
    setActing(true);
    try {
      await requestOrderRefund(order.id, {
        amountCents,
        reason: refundReason.trim(),
        ...(evidenceImages.length > 0
          ? { evidenceObjectKeys: evidenceImages.map((image) => image.objectKey) }
          : {}),
      });
      setEvidenceImages([]);
      await Taro.showToast({ title: '申请已提交，等待审核', icon: 'success' });
      await load();
    } catch (err) {
      void Taro.showToast({ title: getErrorMessage(err, '提交售后失败'), icon: 'none' });
    } finally {
      setActing(false);
    }
  }

  const pending = order?.status === 'PENDING_PAYMENT';
  const payRemainingMs = order && pending ? new Date(order.payExpireAt).getTime() - nowMs : 0;
  const remainingRefundCents = order ? refundRemainingCents(order) : 0;
  const hasPendingRefund = order?.refundOrders.some((refund) => refund.status === 'PENDING') ?? false;
  const canCancelAndRefund =
    order?.status === 'PAID' && remainingRefundCents > 0 && !hasPendingRefund;
  const canApplyAfterSale =
    Boolean(order) &&
    ['PICKING', 'DELIVERING', 'COMPLETED'].includes(order!.status) &&
    remainingRefundCents > 0 &&
    !hasPendingRefund;
  const canSeeRefundActions = order
    ? ['PAID', 'PICKING', 'DELIVERING', 'COMPLETED'].includes(order.status)
    : false;

  return (
    <View className='page'>
      {error ? (
        <View className='error'>
          <View>{error}</View>
          <View
            className='btn btn--small btn--ghost'
            style={{ marginTop: '16rpx' }}
            onClick={() => void load()}
          >
            <Text>重试</Text>
          </View>
        </View>
      ) : null}
      {loading && !order ? <View className='empty'>加载中...</View> : null}

      {order ? (
        <>
          <View className='card'>
            <View className='row-between'>
              <Text className='title'>{orderStatusLabel(order.status)}</Text>
              <Text className='price' style={{ fontSize: '36rpx' }}>
                {formatPrice(order.totalCents - order.discountCents)}
              </Text>
            </View>
            <View className='divider' />
            <View className='muted'>订单号：{order.orderNo}</View>
            <View className='muted'>下单时间：{formatDateTime(order.createdAt)}</View>
            {pending ? (
              <View
                className={`deadline ${payRemainingMs <= 0 ? 'deadline--expired' : ''}`}
              >
                {payRemainingMs > 0
                  ? `剩余支付时间 ${formatCountdown(payRemainingMs)} · 支付截止 ${formatDateTime(order.payExpireAt)}`
                  : `已超过支付截止时间 ${formatDateTime(order.payExpireAt)}，订单即将自动取消`}
              </View>
            ) : null}
            {order.paidAt ? (
              <View className='muted'>支付时间：{formatDateTime(order.paidAt)}</View>
            ) : null}
            {order.cancelledAt ? (
              <View className='muted'>取消时间：{formatDateTime(order.cancelledAt)}</View>
            ) : null}
            {pending ? (
              <View className='btn-row'>
                <View
                  className={`btn btn--small ${acting ? 'btn--disabled' : ''}`}
                  onClick={() => void pay()}
                >
                  <Text>模拟支付</Text>
                </View>
                <View
                  className={`btn btn--small btn--danger ${acting ? 'btn--disabled' : ''}`}
                  onClick={() => void cancel()}
                >
                  <Text>取消订单</Text>
                </View>
              </View>
            ) : null}
            {order.status === 'DELIVERING' ? (
              <View
                className={`btn ${acting ? 'btn--disabled' : ''}`}
                style={{ marginTop: '20rpx' }}
                onClick={() => void confirmReceipt()}
              >
                <Text>{acting ? '处理中...' : '确认收货'}</Text>
              </View>
            ) : null}
          </View>

          {order.waybillNo || order.courierName || order.deliveryRequestedAt ? (
            <View className='card'>
              <View className='row-between' style={{ marginBottom: '12rpx' }}>
                <Text className='subtitle'>配送信息</Text>
                {order.status === 'DELIVERING' ? <Text className='tag'>配送中</Text> : null}
              </View>
              {order.courierName ? (
                <View className='detail-line'>
                  <Text className='muted'>配送骑手</Text>
                  <Text>
                    {order.courierName}
                    {order.courierPhone ? ` / ${order.courierPhone}` : ''}
                  </Text>
                </View>
              ) : null}
              {order.waybillNo ? (
                <View className='detail-line'>
                  <Text className='muted'>运单号</Text>
                  <Text className='waybill-no'>{order.waybillNo}</Text>
                </View>
              ) : null}
              {order.deliveryProvider ? (
                <View className='detail-line'>
                  <Text className='muted'>配送方式</Text>
                  <Text>{DELIVERY_PROVIDER_LABELS[order.deliveryProvider] ?? order.deliveryProvider}</Text>
                </View>
              ) : null}
              {order.deliveryRequestedAt ? (
                <View className='detail-line'>
                  <Text className='muted'>发货时间</Text>
                  <Text>{formatDateTime(order.deliveryRequestedAt)}</Text>
                </View>
              ) : null}
            </View>
          ) : null}

          <View className='card'>
            <View className='subtitle' style={{ marginBottom: '12rpx' }}>
              收货信息
            </View>
            <View className='detail-line'>
              <Text className='muted'>收货人</Text>
              <Text>
                {order.receiverName} / {order.receiverPhone}
              </Text>
            </View>
            <View className='detail-line'>
              <Text className='muted'>地址</Text>
              <Text style={{ flex: 1, textAlign: 'right' }}>{order.addressDetail}</Text>
            </View>
            {order.remark ? (
              <View className='detail-line'>
                <Text className='muted'>备注</Text>
                <Text style={{ flex: 1, textAlign: 'right' }}>{order.remark}</Text>
              </View>
            ) : null}
          </View>

          <View className='card'>
            <View className='subtitle' style={{ marginBottom: '12rpx' }}>
              商品明细
            </View>
            {order.items.map((item, index) => (
              <View key={item.id ?? `${item.productName}-${index}`} className='detail-line'>
                {item.productImageUrl ? (
                  <Image
                    className='detail-thumb'
                    src={resolveAssetUrl(item.productImageUrl)}
                    mode='aspectFill'
                  />
                ) : null}
                <View style={{ flex: 1, minWidth: 0 }}>
                  <View>{item.productName}</View>
                  {item.pricingMode === 'WEIGHT' ? (
                    <>
                      <View className='muted'>
                        预估 {item.estimatedWeightGrams}g · {formatPrice(item.unitPriceCents)}/500g
                      </View>
                      {item.actualWeightGrams != null ? (
                        <View className='muted'>
                          实称 {item.actualWeightGrams}g · 结算{' '}
                          {formatPrice(item.actualSubtotalCents ?? item.subtotalCents)}
                        </View>
                      ) : (
                        <View className='muted'>出库时按实际称重多退少补</View>
                      )}
                    </>
                  ) : (
                    <View className='muted'>
                      {item.skuName} × {item.quantity}
                    </View>
                  )}
                </View>
                <Text>{formatPrice(item.subtotalCents)}</Text>
              </View>
            ))}
            <View className='divider' />
            <View className='row-between'>
              <Text className='muted'>商品合计</Text>
              <Text>{formatPrice(order.totalCents)}</Text>
            </View>
            {order.discountCents > 0 ? (
              <View className='row-between' style={{ marginTop: '12rpx' }}>
                <Text className='muted'>
                  优惠券{order.couponTitle ? `（${order.couponTitle}）` : ''}
                </Text>
                <Text style={{ color: '#d9382f' }}>-{formatPrice(order.discountCents)}</Text>
              </View>
            ) : null}
            <View className='divider' />
            <View className='row-between'>
              <Text className='subtitle'>实付金额</Text>
              <Text className='price'>
                {formatPrice(order.totalCents - order.discountCents)}
              </Text>
            </View>
          </View>

          {canSeeRefundActions ? (
            <View className='card'>
              <View className='subtitle' style={{ marginBottom: '12rpx' }}>
                售后与退款
              </View>
              {hasPendingRefund ? (
                <View className='muted'>已提交退款申请，等待管理端审核。</View>
              ) : remainingRefundCents <= 0 ? (
                <View className='muted'>订单已无可退金额。</View>
              ) : canCancelAndRefund ? (
                <>
                  <View className='muted' style={{ marginBottom: '12rpx' }}>
                    订单已支付且尚未拣货，可直接取消并全额退款{' '}
                    {formatPrice(remainingRefundCents)}。
                  </View>
                  <Input
                    className='input'
                    value={refundReason}
                    maxlength={200}
                    placeholder='取消原因（可选）'
                    onInput={(event) => setRefundReason(event.detail.value)}
                  />
                  <View
                    className={`btn btn--danger ${acting ? 'btn--disabled' : ''}`}
                    style={{ marginTop: '20rpx' }}
                    onClick={() => void cancelAndRefund()}
                  >
                    <Text>{acting ? '处理中...' : `取消并退款 ${formatPrice(remainingRefundCents)}`}</Text>
                  </View>
                </>
              ) : canApplyAfterSale ? (
                <>
                  <View className='muted' style={{ marginBottom: '12rpx' }}>
                    最多可退 {formatPrice(remainingRefundCents)}，提交后由管理端审核。
                  </View>
                  <View className='refund-field'>
                    <Text className='muted'>退款金额（元）</Text>
                    <Input
                      className='input'
                      type='digit'
                      value={refundAmountYuan}
                      maxlength={10}
                      placeholder='例如 5.00'
                      onInput={(event) => setRefundAmountYuan(event.detail.value)}
                    />
                  </View>
                  <View className='refund-field'>
                    <Text className='muted'>售后原因</Text>
                    <Input
                      className='input'
                      value={refundReason}
                      maxlength={200}
                      placeholder='请描述售后原因'
                      onInput={(event) => setRefundReason(event.detail.value)}
                    />
                  </View>
                  <View className='refund-field'>
                    <Text className='muted'>
                      售后凭证（最多 {MAX_REFUND_EVIDENCE_IMAGES} 张，单张不超过 2MB）
                    </Text>
                    <View className='evidence-grid'>
                      {evidenceImages.map((image) => (
                        <View key={image.objectKey} className='evidence-item'>
                          <View
                            onClick={() => previewImages(evidenceImages, image.url)}
                          >
                            <Image
                              className='evidence-thumb'
                              src={resolveAssetUrl(image.url)}
                              mode='aspectFill'
                            />
                          </View>
                          <View
                            className='evidence-remove'
                            onClick={() => removeEvidenceImage(image.objectKey)}
                          >
                            <Text>×</Text>
                          </View>
                        </View>
                      ))}
                      {evidenceImages.length < MAX_REFUND_EVIDENCE_IMAGES ? (
                        <View
                          className={`evidence-add ${uploadingEvidence ? 'btn--disabled' : ''}`}
                          onClick={() => void chooseEvidenceImages()}
                        >
                          <Text>{uploadingEvidence ? '上传中' : '+ 上传'}</Text>
                        </View>
                      ) : null}
                    </View>
                  </View>
                  <View
                    className={`btn ${acting || uploadingEvidence ? 'btn--disabled' : ''}`}
                    style={{ marginTop: '20rpx' }}
                    onClick={() => void applyAfterSale()}
                  >
                    <Text>{acting ? '提交中...' : '提交售后申请'}</Text>
                  </View>
                </>
              ) : null}
            </View>
          ) : null}

          {order.supplements.length > 0 ? (
            <View className='card'>
              <View className='subtitle' style={{ marginBottom: '12rpx' }}>
                称重补差
              </View>
              {order.supplements.map((supplement) => (
                <View key={supplement.id} className='detail-line'>
                  <View style={{ flex: 1 }}>
                    <View>补差单号：{supplement.chargeNo}</View>
                    <View className='muted'>
                      {supplement.status === 'PAID'
                        ? `已收款 ${formatDateTime(supplement.paidAt)}`
                        : '待收款，工作人员将联系您补收差价'}
                    </View>
                  </View>
                  <Text className='price'>{formatPrice(supplement.amountCents)}</Text>
                </View>
              ))}
            </View>
          ) : null}

          {order.refundOrders.length > 0 ? (
            <View className='card'>
              <View className='subtitle' style={{ marginBottom: '12rpx' }}>
                退款记录
              </View>
              {order.refundOrders.map((refund) => (
                <View key={refund.id} className='detail-line'>
                  <View style={{ flex: 1 }}>
                    <View>
                      {REFUND_TYPE_LABELS[refund.type] ?? refund.type} ·{' '}
                      {formatPrice(refund.amountCents)}
                    </View>
                    <View className='muted'>
                      {REFUND_STATUS_LABELS[refund.status] ?? refund.status} ·{' '}
                      {formatDateTime(refund.createdAt)}
                    </View>
                    {refund.reason ? <View className='muted'>{refund.reason}</View> : null}
                    {refund.evidenceImages?.length > 0 ? (
                      <View className='evidence-grid evidence-grid--compact'>
                        {refund.evidenceImages.map((image: RefundEvidenceImage) => (
                          <View
                            key={image.id}
                            onClick={() => previewImages(refund.evidenceImages, image.url)}
                          >
                            <Image
                              className='evidence-thumb evidence-thumb--small'
                              src={resolveAssetUrl(image.url)}
                              mode='aspectFill'
                            />
                          </View>
                        ))}
                      </View>
                    ) : null}
                  </View>
                  <Text className={`refund-status refund-status--${refund.status.toLowerCase()}`}>
                    {REFUND_STATUS_LABELS[refund.status] ?? refund.status}
                  </Text>
                </View>
              ))}
            </View>
          ) : null}

          <View className='card'>
            <View className='subtitle' style={{ marginBottom: '12rpx' }}>
              订单进度
            </View>
            {order.statusLogs.map((log) => (
              <View key={log.id} className='status-log'>
                <View className='status-log__dot' />
                <View style={{ flex: 1 }}>
                  <View>
                    {log.fromStatus
                      ? `${orderStatusLabel(log.fromStatus)} → ${orderStatusLabel(log.toStatus)}`
                      : orderStatusLabel(log.toStatus)}
                  </View>
                  {log.remark ? <View className='muted'>{log.remark}</View> : null}
                  <View className='muted'>{formatDateTime(log.createdAt)}</View>
                </View>
              </View>
            ))}
          </View>

          {order.subscribeMessages.length > 0 ? (
            <View className='card'>
              <View className='row-between' style={{ marginBottom: '12rpx' }}>
                <Text className='subtitle'>消息通知</Text>
                <Text className='muted'>共 {order.subscribeMessages.length} 条</Text>
              </View>
              {order.subscribeMessages.map((message, index) => (
                <View
                  key={`${message.template}-${message.createdAt}-${index}`}
                  className='notify-log'
                >
                  <View className='row-between'>
                    <Text className='notify-log__title'>{message.title}</Text>
                    <Text
                      className={`notify-status notify-status--${message.status.toLowerCase()}`}
                    >
                      {SUBSCRIBE_STATUS_LABELS[message.status] ?? message.status}
                    </Text>
                  </View>
                  <View className='notify-log__content'>{message.content}</View>
                  {message.status === 'FAILED' ? (
                    <View className='muted'>发送失败，系统将自动重试</View>
                  ) : null}
                  <View className='muted'>
                    {formatDateTime(message.sentAt ?? message.createdAt)}
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          {order.payments.length > 0 ? (
            <View className='card'>
              <View className='subtitle' style={{ marginBottom: '12rpx' }}>
                支付记录
              </View>
              {order.payments.map((payment) => (
                <View key={payment.id} className='detail-line'>
                  <View style={{ flex: 1 }}>
                    <View>{payment.transactionId}</View>
                    <View className='muted'>{formatDateTime(payment.createdAt)}</View>
                  </View>
                  <Text className='price'>{formatPrice(payment.amountCents)}</Text>
                </View>
              ))}
            </View>
          ) : null}

          <View className='btn-row' style={{ justifyContent: 'center', marginTop: '32rpx' }}>
            <View
              className='btn btn--small btn--ghost'
              onClick={() => void Taro.redirectTo({ url: '/pages/orders/index' })}
            >
              <Text>全部订单</Text>
            </View>
            <View
              className='btn btn--small btn--ghost'
              onClick={() => void Taro.reLaunch({ url: '/pages/index/index' })}
            >
              <Text>继续购物</Text>
            </View>
          </View>
        </>
      ) : null}
    </View>
  );
}
