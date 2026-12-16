import { Text, View } from '@tarojs/components';
import { formatPrice } from '@supermarket/shared';
import './index.scss';

export default function Index() {
  return (
    <View className='index'>
      <Text className='index__title'>本地超市</Text>
      <Text className='index__hint'>3 km 即时配送 · 示例价格 {formatPrice(1990)}</Text>
    </View>
  );
}
