export default defineAppConfig({
  pages: [
    'pages/index/index',
    'pages/product/index',
    'pages/cart/index',
    'pages/checkout/index',
    'pages/coupons/index',
    'pages/orders/index',
    'pages/order-detail/index',
  ],
  window: {
    backgroundTextStyle: 'light',
    navigationBarBackgroundColor: '#ffffff',
    navigationBarTitleText: '本地超市',
    navigationBarTextStyle: 'black',
  },
});
