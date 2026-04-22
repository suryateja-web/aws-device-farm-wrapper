variable "aws_region" {
  description = "Device Farm mobile projects are available in us-west-2."
  type        = string
  default     = "us-west-2"
}

variable "project_name" {
  description = "Device Farm project name."
  type        = string
  default     = "rooterpassport"
}

variable "device_pool_name" {
  description = "Single-device pool name."
  type        = string
  default     = "detector-runner-s25-ultra"
}

variable "device_arn" {
  description = "Single Device Farm device ARN. Default is Samsung Galaxy S25 Ultra."
  type        = string
  default     = "arn:aws:devicefarm:us-west-2::device:DF55D3152CC94B6BAC3FA52333390D86"
}

variable "results_bucket_name" {
  description = "Optional bucket for copied run outputs. Leave null to create a generated-name bucket."
  type        = string
  default     = null
}
