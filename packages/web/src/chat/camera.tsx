import { Camera, CameraOff } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Button } from "../ui/button.tsx";
import { Dialog, DialogContent, DialogTitle } from "../ui/dialog.tsx";
import { IconTooltip } from "../ui/icon-tooltip.tsx";
import { Spinner } from "../ui/spinner.tsx";

/** The camera is on only while this is open and no picture has been taken. */
export function CameraDialog({
  onPhoto,
  onClose,
}: {
  onPhoto: (file: File) => void;
  onClose: () => void;
}) {
  const video = useRef<HTMLVideoElement>(null);
  const [ready, setReady] = useState(false);
  const [problem, setProblem] = useState("");
  const [shot, setShot] = useState<{ file: File; url: string } | null>(null);

  useEffect(() => {
    if (shot) return () => URL.revokeObjectURL(shot.url);
    let stream: MediaStream | undefined;
    let left = false;
    setReady(false);
    const open = navigator.mediaDevices
      ? navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 1920 } } })
      : Promise.reject(new Error("no camera"));
    open.then(
      (opened) => {
        stream = opened;
        if (left) return stop(opened);
        if (video.current) video.current.srcObject = opened;
      },
      (error: unknown) => {
        const refused = error instanceof DOMException && error.name === "NotAllowedError";
        setProblem(
          refused
            ? "The camera is not allowed. Allow it for RightThere in the privacy settings of your computer or browser."
            : "No camera was found, or another program is using it.",
        );
      },
    );
    return () => {
      left = true;
      if (stream) stop(stream);
    };
  }, [shot]);

  const take = () => {
    const from = video.current;
    if (!from?.videoWidth) return;
    const canvas = document.createElement("canvas");
    canvas.width = from.videoWidth;
    canvas.height = from.videoHeight;
    canvas.getContext("2d")?.drawImage(from, 0, 0);
    canvas.toBlob(
      (blob) => {
        if (!blob) return;
        const file = new File([blob], "Photo.jpg", { type: "image/jpeg" });
        setShot({ file, url: URL.createObjectURL(blob) });
      },
      "image/jpeg",
      0.92,
    );
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="gap-0 overflow-hidden p-0 sm:max-w-[560px]" showCloseButton={false}>
        <DialogTitle className="sr-only">Take a photo</DialogTitle>
        <div className="relative grid aspect-[4/3] place-items-center bg-black text-white">
          {problem ? (
            <div role="alert" className="grid max-w-80 justify-items-center gap-3 px-6 text-center">
              <CameraOff aria-hidden="true" className="size-8 opacity-70" />
              <p className="text-body">{problem}</p>
            </div>
          ) : shot ? (
            <img src={shot.url} alt="What you just took" className="size-full object-contain" />
          ) : (
            <>
              {ready ? null : <Spinner className="absolute size-6" />}
              <video
                ref={video}
                autoPlay
                playsInline
                muted
                onLoadedData={() => setReady(true)}
                // Mirrored like a real mirror. The photo itself is not.
                className="size-full -scale-x-100 object-contain"
              />
            </>
          )}
        </div>
        <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-3 p-4">
          <Button variant="ghost" className="justify-self-start" onClick={onClose}>
            Cancel
          </Button>
          {problem || shot ? (
            <span />
          ) : (
            <IconTooltip label="Take the photo">
              <button
                type="button"
                aria-label="Take the photo"
                disabled={!ready}
                onClick={take}
                className="press grid size-13 place-items-center rounded-full border-2 border-ink/25 bg-ink text-app outline-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus disabled:opacity-40"
              >
                <Camera aria-hidden="true" size={21} />
              </button>
            </IconTooltip>
          )}
          {shot ? (
            <span className="flex gap-2 justify-self-end">
              <Button variant="secondary" onClick={() => setShot(null)}>
                Again
              </Button>
              <Button autoFocus onClick={() => onPhoto(shot.file)}>
                Use photo
              </Button>
            </span>
          ) : null}
        </div>
      </DialogContent>
    </Dialog>
  );
}

function stop(stream: MediaStream) {
  for (const track of stream.getTracks()) track.stop();
}
