<script setup lang="ts">
import { ref } from 'vue';
import { ElMessage } from 'element-plus';
import { adminApi, type UploadedProductImage } from '../api/admin';
import { resolveAssetUrl } from '../api/http';

const MAX_IMAGES = 9;
const MAX_IMAGE_BYTES = 2 * 1024 * 1024;

const images = defineModel<UploadedProductImage[]>({ required: true });
const emit = defineEmits<{
  (event: 'remove', image: UploadedProductImage): void;
}>();
const fileInput = ref<HTMLInputElement | null>(null);
const uploading = ref(false);

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(new Error('读取图片失败'));
    reader.readAsDataURL(file);
  });
}

async function handleFileSelected(event: Event): Promise<void> {
  const input = event.target as HTMLInputElement;
  const file = input.files?.[0];
  input.value = '';
  if (!file) {
    return;
  }
  if (images.value.length >= MAX_IMAGES) {
    ElMessage.warning(`最多上传 ${MAX_IMAGES} 张图片`);
    return;
  }
  if (file.size > MAX_IMAGE_BYTES) {
    ElMessage.warning('图片大小不能超过 2MB');
    return;
  }
  uploading.value = true;
  try {
    const dataUrl = await readFileAsDataUrl(file);
    const uploaded = await adminApi.uploadImage(dataUrl);
    images.value = [
      ...images.value,
      { objectKey: uploaded.objectKey, url: uploaded.url },
    ];
  } catch (error) {
    ElMessage.error(error instanceof Error ? error.message : '上传图片失败');
  } finally {
    uploading.value = false;
  }
}

function moveImage(index: number, delta: number): void {
  const target = index + delta;
  if (target < 0 || target >= images.value.length) {
    return;
  }
  const next = [...images.value];
  const [item] = next.splice(index, 1);
  if (item) {
    next.splice(target, 0, item);
  }
  images.value = next;
}

function removeImage(index: number): void {
  const target = images.value[index];
  if (!target) {
    return;
  }
  images.value = images.value.filter((_, current) => current !== index);
  emit('remove', target);
}
</script>

<template>
  <div class="image-manager">
    <div v-for="(image, index) in images" :key="image.objectKey" class="image-item">
      <el-image
        class="image-item__preview"
        :src="resolveAssetUrl(image.url)"
        :preview-src-list="[resolveAssetUrl(image.url)]"
        preview-teleported
        fit="cover"
      />
      <div class="image-item__actions">
        <el-button link size="small" :disabled="index === 0" @click="moveImage(index, -1)">
          上移
        </el-button>
        <el-button
          link
          size="small"
          :disabled="index === images.length - 1"
          @click="moveImage(index, 1)"
        >
          下移
        </el-button>
        <el-button link size="small" type="danger" @click="removeImage(index)">删除</el-button>
      </div>
    </div>
    <el-button
      v-if="images.length < MAX_IMAGES"
      :loading="uploading"
      @click="fileInput?.click()"
    >
      上传图片
    </el-button>
    <input
      ref="fileInput"
      class="hidden-file"
      type="file"
      accept="image/jpeg,image/png,image/webp"
      @change="handleFileSelected"
    />
    <div class="muted">支持 JPEG/PNG/WebP，单张不超过 2MB，最多 9 张，第一张作为封面</div>
  </div>
</template>

<style scoped>
.image-manager {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 12px;
  width: 100%;
}

.image-item {
  width: 112px;
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  overflow: hidden;
  background: #ffffff;
}

.image-item__preview {
  display: block;
  width: 112px;
  height: 112px;
}

.image-item__actions {
  display: flex;
  justify-content: space-between;
  padding: 2px 4px;
}

.image-item__actions :deep(.el-button + .el-button) {
  margin-left: 0;
}

.hidden-file {
  display: none;
}

.muted {
  width: 100%;
  color: #909399;
  font-size: 12px;
  line-height: 1.5;
}
</style>
