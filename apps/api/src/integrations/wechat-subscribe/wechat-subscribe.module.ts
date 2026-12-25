import { Module } from '@nestjs/common';
import { StoresModule } from '../../stores/stores.module';
import { StoreClock } from '../../stores/store-clock';
import {
  MockWechatSubscribeDriver,
  WECHAT_SUBSCRIBE_DRIVER,
} from './wechat-subscribe.driver';
import { WechatSubscribeService } from './wechat-subscribe.service';

@Module({
  imports: [StoresModule],
  providers: [
    {
      provide: WECHAT_SUBSCRIBE_DRIVER,
      inject: [StoreClock],
      useFactory: (clock: StoreClock) => new MockWechatSubscribeDriver(clock),
    },
    WechatSubscribeService,
  ],
  exports: [WechatSubscribeService],
})
export class WechatSubscribeModule {}
