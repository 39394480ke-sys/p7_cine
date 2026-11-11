"""Bounded streaming state for the pinned official EdgeTAM video predictor."""
from collections import OrderedDict
from pathlib import Path

import cv2
import numpy as np
import torch

# Retain more than EdgeTAM's seven mask memories and sixteen object pointers.
MEMORY_FRAMES = 32
IMAGE_SIZE = 1024


def load_predictor(checkpoint):
    from unittest.mock import patch

    from hydra.utils import instantiate
    from omegaconf import OmegaConf
    from sam2.modeling.backbones import timm as backbone
    import sam2.sam2_video_predictor as video_predictor

    create_model = backbone.create_model

    def without_imagenet(*args, **kwargs):
        # The official checkpoint contains the backbone. Never download ImageNet.
        return create_model(*args, **{**kwargs, "pretrained": False})

    # No progress bars for a one-frame stream in a background service.
    video_predictor.tqdm = lambda iterable, **kwargs: iterable
    with patch.object(backbone, "create_model", without_imagenet):
        # The official wheel omits YAML data; ship the unchanged model structure
        # from the same pinned commit. This is not a user tuning configuration.
        config = OmegaConf.load(Path(__file__).with_name("edgetam.yaml"))
        config.model._target_ = "sam2.sam2_video_predictor.SAM2VideoPredictor"
        OmegaConf.resolve(config)
        predictor = instantiate(config.model, _recursive_=True)
        weights = torch.load(checkpoint, map_location="cpu", weights_only=True)["model"]
        predictor.load_state_dict(weights, strict=True)
        return predictor.to("mps").eval()



class EdgeStream:
    """Only inference state is session-owned; weights are shared and serialized."""

    def __init__(self, predictor):
        self.predictor = predictor
        self.index = -1
        self.state = None
        self.device = torch.device("mps")
        self.mean = torch.tensor([.485, .456, .406], device=self.device)[:, None, None]
        self.std = torch.tensor([.229, .224, .225], device=self.device)[:, None, None]

    @torch.inference_mode()
    def step(self, image, box=None):
        self.index += 1
        i = self.index
        rgb = cv2.resize(cv2.cvtColor(image, cv2.COLOR_BGR2RGB), (IMAGE_SIZE, IMAGE_SIZE))
        tensor = torch.from_numpy(rgb).permute(2, 0, 1).float().to(self.device) / 255
        tensor = (tensor - self.mean) / self.std
        p = self.predictor
        if i == 0:
            if box is None:
                raise ValueError("EdgeTAM needs the selected box on its first frame")
            self.state = dict(
                images={0: tensor}, num_frames=1,
                offload_video_to_cpu=False, offload_state_to_cpu=False,
                video_height=image.shape[0], video_width=image.shape[1],
                device=self.device, storage_device=self.device,
                point_inputs_per_obj={}, mask_inputs_per_obj={}, cached_features={},
                constants={}, obj_id_to_idx=OrderedDict(), obj_idx_to_id=OrderedDict(),
                obj_ids=[], output_dict_per_obj={}, temp_output_dict_per_obj={},
                output_dict={"cond_frame_outputs": {}, "non_cond_frame_outputs": {}},
                consolidated_frame_inds={"cond_frame_outputs": set(), "non_cond_frame_outputs": set()},
                tracking_has_started=False, frames_already_tracked={},
            )
            x, y, w, h = box
            p.add_new_points_or_box(
                self.state, frame_idx=0, obj_id=1,
                box=np.array([x, y, x + w, y + h], dtype=np.float32),
            )
        s = self.state
        s["images"] = {i: tensor}
        s["num_frames"] = i + 1
        for _, _, mask in p.propagate_in_video(s, start_frame_idx=i, max_frame_num_to_track=0):
            pass
        outputs = s["output_dict"]
        output = outputs["cond_frame_outputs"].get(i, outputs["non_cond_frame_outputs"].get(i))
        logit = float(output["object_score_logits"].item())
        ys, xs = np.where((mask[0, 0] > 0).cpu().numpy())
        found = None if not len(xs) else [
            int(xs.min()), int(ys.min()), int(xs.max() - xs.min() + 1), int(ys.max() - ys.min() + 1),
        ]
        # Keep the original conditioning frame forever, but bound every per-frame index.
        for group in [outputs, *s["output_dict_per_obj"].values()]:
            for key in list(group["non_cond_frame_outputs"]):
                if key < i - MEMORY_FRAMES:
                    del group["non_cond_frame_outputs"][key]
        for key in list(s["frames_already_tracked"]):
            if key != 0 and key < i - MEMORY_FRAMES:
                del s["frames_already_tracked"][key]
        s["consolidated_frame_inds"]["non_cond_frame_outputs"].intersection_update(
            range(max(0, i - MEMORY_FRAMES), i + 1)
        )
        torch.mps.synchronize()
        return found, logit
