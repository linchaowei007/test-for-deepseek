<script setup lang="ts">
import { reactive, ref } from 'vue';
import { ElButton, ElInput } from 'element-plus';
import { adminApi, type AdminLoginResult } from './api/admin';

const emit = defineEmits<{
  loggedIn: [result: AdminLoginResult];
}>();

const form = reactive({
  username: '',
  password: '',
});
const submitting = ref(false);
const errorMessage = ref('');

async function submit(): Promise<void> {
  if (submitting.value) {
    return;
  }
  const username = form.username.trim();
  if (!username || !form.password) {
    errorMessage.value = '请输入用户名和密码';
    return;
  }
  submitting.value = true;
  errorMessage.value = '';
  try {
    const result = await adminApi.login(username, form.password);
    emit('loggedIn', result);
  } catch (error) {
    errorMessage.value = error instanceof Error ? error.message : '登录失败，请稍后重试';
  } finally {
    submitting.value = false;
  }
}
</script>

<template>
  <main class="login-shell">
    <section class="login-brand" aria-label="本地超市管理后台">
      <div class="brand-top">
        <span class="brand-mark" aria-hidden="true"></span>
        <span class="brand-name">本地超市</span>
      </div>

      <div class="brand-copy">
        <p class="brand-kicker">门店运营后台</p>
        <h1>把每一单，<br />稳稳送到 3 公里内。</h1>
        <p class="brand-note">商品、库存、订单与退款，在一个工作台里完成。</p>
      </div>

      <div class="radius-visual" aria-hidden="true">
        <div class="radius-ring radius-ring--outer"><span>3 km</span></div>
        <div class="radius-ring radius-ring--inner"></div>
        <div class="radius-dot"></div>
      </div>
    </section>

    <section class="login-panel">
      <form class="login-form" @submit.prevent="submit">
        <header class="form-head">
          <h2>登录管理后台</h2>
          <p>使用管理员账号继续</p>
        </header>

        <label class="field">
          <span>用户名</span>
          <el-input
            v-model="form.username"
            size="large"
            maxlength="50"
            autocomplete="username"
            placeholder="请输入用户名"
            :disabled="submitting"
          />
        </label>

        <label class="field">
          <span>密码</span>
          <el-input
            v-model="form.password"
            size="large"
            type="password"
            show-password
            maxlength="200"
            autocomplete="current-password"
            placeholder="请输入密码"
            :disabled="submitting"
          />
        </label>

        <p v-if="errorMessage" class="form-error" role="alert">{{ errorMessage }}</p>

        <el-button
          class="submit-button"
          type="primary"
          size="large"
          native-type="submit"
          :loading="submitting"
        >
          登录
        </el-button>
      </form>

      <p class="panel-foot">仅限授权员工使用</p>
    </section>
  </main>
</template>

<style scoped>
.login-shell {
  --ink: #10281f;
  --leaf: #1d5c43;
  --leaf-deep: #0e3326;
  --leaf-pressed: #0a271d;
  --lime: #d7ea9e;
  --paper: #f3f5ef;
  --stone: #5d6b64;
  --line: #d5ddd3;
  --danger: #a93b2f;

  min-height: 100vh;
  display: grid;
  grid-template-columns: minmax(0, 1.08fr) minmax(400px, 0.92fr);
  background: var(--paper);
  color: var(--ink);
  font-family:
    'Noto Sans SC', 'Source Han Sans SC', 'PingFang SC', 'Microsoft YaHei', sans-serif;
}

.login-brand {
  position: relative;
  overflow: hidden;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: clamp(32px, 5vw, 72px);
  background: var(--leaf-deep);
  color: #f7faf3;
}

.brand-top {
  display: flex;
  align-items: center;
  gap: 12px;
}

.brand-mark {
  width: 18px;
  height: 18px;
  border-radius: 4px 10px 4px 10px;
  background: var(--lime);
}

.brand-name {
  font-size: 16px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.brand-copy {
  position: relative;
  z-index: 1;
  max-width: 30rem;
}

.brand-kicker {
  margin: 0 0 18px;
  color: var(--lime);
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.14em;
}

.brand-copy h1 {
  margin: 0 0 20px;
  font-size: clamp(34px, 4.2vw, 58px);
  line-height: 1.18;
  font-weight: 700;
  letter-spacing: -0.03em;
}

.brand-note {
  margin: 0;
  max-width: 22rem;
  color: rgba(247, 250, 243, 0.72);
  font-size: 15px;
  line-height: 1.8;
}

.radius-visual {
  position: absolute;
  right: clamp(-120px, -4vw, -40px);
  bottom: clamp(-130px, -5vw, -50px);
  width: clamp(280px, 32vw, 460px);
  aspect-ratio: 1;
  pointer-events: none;
}

.radius-ring {
  position: absolute;
  border-radius: 50%;
  border: 1px solid rgba(215, 234, 158, 0.28);
}

.radius-ring--outer {
  inset: 0;
}

.radius-ring--outer span {
  position: absolute;
  top: 14%;
  left: 13%;
  color: var(--lime);
  font-size: 13px;
  font-weight: 600;
  letter-spacing: 0.08em;
}

.radius-ring--inner {
  inset: 25%;
  border-color: rgba(215, 234, 158, 0.22);
}

.radius-dot {
  position: absolute;
  top: 50%;
  left: 50%;
  width: 14px;
  height: 14px;
  margin: -7px 0 0 -7px;
  border-radius: 50%;
  background: var(--lime);
  box-shadow: 0 0 0 10px rgba(215, 234, 158, 0.12);
}

.login-panel {
  position: relative;
  display: flex;
  flex-direction: column;
  justify-content: center;
  padding: clamp(36px, 6vw, 96px);
}

.login-form {
  width: 100%;
  max-width: 380px;
  margin: 0 auto;
}

.form-head h2 {
  margin: 0 0 8px;
  font-size: clamp(28px, 3vw, 36px);
  line-height: 1.25;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.form-head p {
  margin: 0 0 32px;
  color: var(--stone);
  font-size: 15px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 8px;
  margin-bottom: 20px;
  color: var(--ink);
  font-size: 14px;
  font-weight: 600;
}

.field :deep(.el-input__wrapper) {
  padding: 4px 14px;
  border-radius: 8px;
  background: #ffffff;
  box-shadow: 0 0 0 1px var(--line) inset;
}

.field :deep(.el-input__wrapper.is-focus) {
  box-shadow: 0 0 0 2px var(--leaf) inset;
}

.form-error {
  margin: -4px 0 16px;
  color: var(--danger);
  font-size: 13px;
  line-height: 1.5;
}

.submit-button {
  width: 100%;
  height: 46px;
  border-radius: 8px;
  font-weight: 600;
  letter-spacing: 0.04em;
  --el-button-bg-color: var(--leaf);
  --el-button-border-color: var(--leaf);
  --el-button-hover-bg-color: #174c37;
  --el-button-hover-border-color: #174c37;
  --el-button-active-bg-color: var(--leaf-pressed);
  --el-button-active-border-color: var(--leaf-pressed);
}

.panel-foot {
  position: absolute;
  right: 0;
  bottom: 24px;
  left: 0;
  margin: 0;
  color: #8a968f;
  font-size: 12px;
  text-align: center;
}

@media (max-width: 820px) {
  .login-shell {
    grid-template-columns: 1fr;
  }

  .login-brand {
    min-height: 220px;
    padding: 28px;
  }

  .brand-copy h1 {
    font-size: 28px;
  }

  .brand-note {
    display: none;
  }

  .radius-visual {
    display: none;
  }

  .login-panel {
    padding: 36px 24px 80px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .submit-button {
    transition: none;
  }
}
</style>
