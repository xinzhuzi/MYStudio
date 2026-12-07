import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AIScreenplay, GenerationConfig, WorkerEvent } from '@/lib/ai/core';

const transferMocks = vi.hoisted(() => ({
  prepareOne: vi.fn(),
  prepareMany: vi.fn(),
  addMedia: vi.fn(),
  completeScene: vi.fn(),
  projectId: 'project-a',
}));

vi.mock('@/lib/ai/image-transfer', () => ({
  prepareReferenceImageForTransfer: transferMocks.prepareOne,
  prepareReferenceImagesForTransfer: transferMocks.prepareMany,
}));
vi.mock('@/stores/project/project-store', () => ({
  useProjectStore: { getState: () => ({
    activeProjectId: transferMocks.projectId,
    activeProject: { id: transferMocks.projectId },
  }) },
}));
vi.mock('@/stores/media/media-store', () => ({
  useMediaStore: { getState: () => ({
    addMediaFile: transferMocks.addMedia,
    getOrCreateCategoryFolder: () => 'video-folder',
  }) },
}));
vi.mock('@/stores/director/director-store', () => ({
  useDirectorStore: { getState: () => ({ onSceneCompleted: transferMocks.completeScene }) },
}));

import { AIWorkerBridge } from './worker-bridge';

function screenplayWithFrame(imageUrl: string): AIScreenplay {
  return {
    id: 'screenplay-1',
    title: 'test',
    scenes: [{ sceneId: 1, imageUrl }],
  } as AIScreenplay;
}

function configWithReferences(referenceImages: string[]): GenerationConfig {
  return { characterReferenceImages: referenceImages } as unknown as GenerationConfig;
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => { resolve = done; });
  return { promise, resolve };
}

async function fakeBridge() {
  const transport = { onmessage: undefined as ((event: { data: WorkerEvent }) => void) | undefined, postMessage: vi.fn() };
  vi.stubGlobal('Worker', function () { return transport; });
  const bridge = new AIWorkerBridge();
  const ready = bridge.initialize();
  const emit = (data: WorkerEvent) => transport.onmessage?.({ data });
  emit({ type: 'WORKER_READY', payload: { version: 'test' } });
  await ready;
  return { bridge, emit, postMessage: transport.postMessage };
}

function sceneOutput(runId: number): WorkerEvent {
  return {
    type: 'SCENE_COMPLETED', runId,
    payload: {
      screenplayId: 'screenplay-1',
      sceneId: 1,
      mediaBlob: new Blob(['fake'], { type: 'video/mp4' }),
      metadata: { duration: 5, width: 1280, height: 720, mimeType: 'video/mp4' },
    },
  };
}

describe('AIWorkerBridge image transfer gate', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    transferMocks.projectId = 'project-a';
  });
  afterEach(() => vi.unstubAllGlobals());

  it('stops preparation before subsequent reference images, frame transfer or worker dispatch', async () => {
    const prepared = deferred<string>();
    transferMocks.prepareOne.mockReturnValueOnce(prepared.promise);
    transferMocks.prepareMany.mockReturnValueOnce(prepared.promise);
    const { bridge, postMessage } = await fakeBridge();
    const controller = new AbortController();
    const pending = bridge.executeScreenplayVideos(
      screenplayWithFrame('project-file://frame.png'),
      configWithReferences(['project-file://first.png', 'project-file://second.png']),
      { signal: controller.signal, projectId: 'project-a', handlers: {} },
    );

    controller.abort();
    prepared.resolve('[image omitted]');
    await pending;
    expect(transferMocks.prepareOne).not.toHaveBeenCalledWith('project-file://second.png');
    expect(transferMocks.prepareOne).not.toHaveBeenCalledWith('project-file://frame.png');
    expect(postMessage).not.toHaveBeenCalled();
  });

  it('cancels only its own dispatched run and discards stale scene output', async () => {
    transferMocks.prepareOne.mockResolvedValue('[image omitted]');
    const { bridge, emit, postMessage } = await fakeBridge();
    const previous = new AbortController();
    const current = new AbortController();
    const onProgress = vi.fn();
    await bridge.executeScreenplayImages(screenplayWithFrame(''), {} as GenerationConfig, {
      signal: previous.signal, projectId: 'project-a', handlers: {},
    });
    await bridge.executeScreenplayVideos(screenplayWithFrame('project-file://frame.png'), {} as GenerationConfig, {
      signal: current.signal, projectId: 'project-a', handlers: { SCENE_PROGRESS: onProgress },
    });
    previous.abort();
    expect(postMessage).toHaveBeenCalledTimes(2);
    emit({
      type: 'SCENE_PROGRESS', runId: 2,
      payload: { screenplayId: 'screenplay-1', sceneId: 1, progress: {
        sceneId: 1, status: 'generating', stage: 'video', progress: 90,
      } },
    });
    expect(onProgress).toHaveBeenCalledTimes(1);

    current.abort();
    expect(postMessage).toHaveBeenLastCalledWith({ type: 'CANCEL', runId: 2, payload: undefined });
    emit(sceneOutput(2));
    expect(transferMocks.addMedia).not.toHaveBeenCalled();
  });

  it('does not write director state after the captured project changes during media import', async () => {
    const imported = deferred<{ id: string }>();
    transferMocks.addMedia.mockReturnValue(imported.promise);
    transferMocks.prepareOne.mockResolvedValue('[image omitted]');
    const { bridge, emit } = await fakeBridge();
    const controller = new AbortController();
    const onComplete = vi.fn();
    await bridge.executeScreenplayVideos(screenplayWithFrame('project-file://frame.png'), {} as GenerationConfig, {
      signal: controller.signal, projectId: 'project-a', handlers: { SCENE_COMPLETED: onComplete },
    });
    emit(sceneOutput(1));
    expect(transferMocks.addMedia).toHaveBeenCalledWith('project-a', expect.objectContaining({ projectId: 'project-a' }));
    transferMocks.projectId = 'project-b';
    imported.resolve({ id: 'old-media' });
    await imported.promise;
    await Promise.resolve();
    expect(onComplete).not.toHaveBeenCalled();
    expect(transferMocks.completeScene).not.toHaveBeenCalled();
  });

  it('commits the imported media ID before reporting a successful run complete', async () => {
    const imported = deferred<{ id: string }>();
    transferMocks.addMedia.mockReturnValue(imported.promise);
    transferMocks.prepareOne.mockResolvedValue('[image omitted]');
    const { bridge, emit, postMessage } = await fakeBridge();
    const controller = new AbortController();
    const completion = vi.fn();
    const onComplete = vi.fn();
    await bridge.executeScreenplayVideos(screenplayWithFrame('project-file://frame.png'), {} as GenerationConfig, {
      signal: controller.signal, projectId: 'project-a',
      handlers: { SCENE_COMPLETED: onComplete, ALL_SCENES_COMPLETED: completion },
    });
    emit(sceneOutput(1));
    emit({
      type: 'ALL_SCENES_COMPLETED', runId: 1,
      payload: { screenplayId: 'screenplay-1', completedCount: 1, failedCount: 0, totalCount: 1 },
    });
    expect(completion).not.toHaveBeenCalled();

    imported.resolve({ id: 'imported-media' });
    await vi.waitFor(() => expect(completion).toHaveBeenCalledTimes(1));
    expect(onComplete).toHaveBeenCalledWith(expect.objectContaining({ sceneId: 1, mediaId: 'imported-media' }));
    expect(onComplete.mock.invocationCallOrder[0]).toBeLessThan(completion.mock.invocationCallOrder[0]);
    controller.abort();
    expect(postMessage).toHaveBeenCalledTimes(1);
  });

  it('prepares character references before posting an image-generation command', async () => {
    transferMocks.prepareMany.mockResolvedValue(['data:image/jpeg;base64,c2FmZQ==']);
    const postMessage = vi.fn();
    const bridge = new AIWorkerBridge();
    Object.assign(bridge, { worker: { postMessage } });

    await bridge.executeScreenplayImages(
      screenplayWithFrame('local-image://unused-for-image-only'),
      configWithReferences(['local-image://character.png']),
    );

    expect(transferMocks.prepareMany).toHaveBeenCalledWith(['local-image://character.png']);
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'EXECUTE_SCREENPLAY_IMAGES',
      payload: expect.objectContaining({
        config: expect.objectContaining({
          characterReferenceImages: ['data:image/jpeg;base64,c2FmZQ=='],
        }),
      }),
    }));
  });

  it('prepares the video frame and references before posting a video command', async () => {
    transferMocks.prepareMany.mockResolvedValue(['data:image/jpeg;base64,cmVm']);
    transferMocks.prepareOne.mockResolvedValue('data:image/jpeg;base64,ZnJhbWU=');
    const postMessage = vi.fn();
    const bridge = new AIWorkerBridge();
    Object.assign(bridge, { worker: { postMessage } });

    await bridge.executeScreenplayVideos(
      screenplayWithFrame('project-file://shot-001.png'),
      configWithReferences(['file:///character.png']),
    );

    expect(transferMocks.prepareOne).toHaveBeenCalledWith('project-file://shot-001.png');
    expect(postMessage).toHaveBeenCalledWith(expect.objectContaining({
      type: 'EXECUTE_SCREENPLAY_VIDEOS',
      payload: expect.objectContaining({
        screenplay: expect.objectContaining({
          scenes: [expect.objectContaining({ imageUrl: 'data:image/jpeg;base64,ZnJhbWU=' })],
        }),
      }),
    }));
  });

  it('does not post a command when thumbnail preparation fails', async () => {
    transferMocks.prepareMany.mockRejectedValue(new Error('参考图发送前缩略失败'));
    const postMessage = vi.fn();
    const bridge = new AIWorkerBridge();
    Object.assign(bridge, { worker: { postMessage } });

    await expect(bridge.executeScreenplayImages(
      screenplayWithFrame('https://cdn.example.com/frame.png'),
      configWithReferences(['data:image/png;base64,%%%']),
    )).rejects.toThrow('参考图发送前缩略失败');
    expect(postMessage).not.toHaveBeenCalled();
  });
});
