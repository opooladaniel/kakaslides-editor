// Decodes a video with Windows' own decoder (Media Foundation) and prints a checksum of every
// frame's luma, one per line: mf.exe held.mp4 > got.txt
#include <windows.h>
#include <mfapi.h>
#include <mfidl.h>
#include <mfreadwrite.h>
#include <mferror.h>
#include <cstdio>
#pragma comment(lib, "mfplat")
#pragma comment(lib, "mfreadwrite")
#pragma comment(lib, "mfuuid")
#pragma comment(lib, "ole32")
#define TRY(x) do { HRESULT hr_ = (x); if (FAILED(hr_)) { fprintf(stderr, "%s: 0x%08lx\n", #x, hr_); return 1; } } while (0)

int wmain(int argc, wchar_t** argv) {
  if (argc < 2) return 2;
  TRY(CoInitializeEx(nullptr, COINIT_MULTITHREADED));
  TRY(MFStartup(MF_VERSION));
  IMFSourceReader* reader = nullptr;
  TRY(MFCreateSourceReaderFromURL(argv[1], nullptr, &reader));
  IMFMediaType* want = nullptr;
  TRY(MFCreateMediaType(&want));
  want->SetGUID(MF_MT_MAJOR_TYPE, MFMediaType_Video);
  want->SetGUID(MF_MT_SUBTYPE, MFVideoFormat_NV12);
  const DWORD video = (DWORD)MF_SOURCE_READER_FIRST_VIDEO_STREAM;
  TRY(reader->SetCurrentMediaType(video, nullptr, want));
  const UINT32 W = 1920, H = 1080;
  LONGLONG last = -1;
  int n = 0;
  for (;;) {
    DWORD flags = 0;
    LONGLONG time = 0;
    IMFSample* sample = nullptr;
    TRY(reader->ReadSample(video, 0, nullptr, &flags, &time, &sample));
    if (sample) {
      if (time <= last) { fprintf(stderr, "frame %d: time goes back\n", n); return 1; }
      last = time;
      IMFMediaType* now = nullptr;
      TRY(reader->GetCurrentMediaType(video, &now));
      UINT32 w = 0, h = 0;
      TRY(MFGetAttributeSize(now, MF_MT_FRAME_SIZE, &w, &h));
      now->Release();
      IMFMediaBuffer* buf = nullptr;
      TRY(sample->ConvertToContiguousBuffer(&buf));
      BYTE* p = nullptr;
      DWORD len = 0;
      TRY(buf->Lock(&p, nullptr, &len));
      if (w < W || h < H || len < w * h * 3 / 2) { fprintf(stderr, "odd frame %ux%u, %lu bytes\n", w, h, len); return 1; }
      // As FFmpeg's framecrc: Adler-32 that starts from 0
      unsigned long a = 0, b = 0;
      for (UINT32 y = 0; y < H; y++)
        for (UINT32 x = 0; x < W; x++) { a = (a + p[y * w + x]) % 65521; b = (b + a) % 65521; }
      printf("0x%08lx\n", (b << 16) | a);
      n++;
      buf->Unlock();
      buf->Release();
      sample->Release();
    }
    if (flags & MF_SOURCE_READERF_ENDOFSTREAM) break;
  }
  fprintf(stderr, "%d frames decoded by Media Foundation\n", n);
  return 0;
}
