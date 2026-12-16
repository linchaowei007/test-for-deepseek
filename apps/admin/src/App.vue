<script setup lang="ts">
import { formatPrice } from '@supermarket/shared';

const examplePrice = formatPrice(1990);
</script>

<template>
  <el-container class="admin-layout">
    <el-header class="admin-header">
      <span class="admin-title">本地超市管理后台</span>
    </el-header>
    <el-main>
      <el-card shadow="never">
        <p>开发环境已就绪，示例金额：{{ examplePrice }}</p>
        <el-button type="primary">开始使用</el-button>
      </el-card>
    </el-main>
  </el-container>
</template>

<style scoped>
.admin-layout {
  min-height: 100vh;
}

.admin-header {
  display: flex;
  align-items: center;
  border-bottom: 1px solid var(--el-border-color);
}

.admin-title {
  font-size: 18px;
  font-weight: 600;
}
</style>
