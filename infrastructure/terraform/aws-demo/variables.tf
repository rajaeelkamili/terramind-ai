variable "region" {
  type    = string
  default = "eu-north-1" # Stockholm: the region AWS gives to new sign-ups from Morocco
}

variable "instance_type" {
  description = "Server type. The default is marked 'Free tier eligible' by AWS; AWS Academy labs are limited to t3.small."
  type        = string
  default     = "m7i-flex.large"
  validation {
    condition     = contains(["m7i-flex.large", "c7i-flex.large", "t3.small"], var.instance_type)
    error_message = "Use m7i-flex.large (8 GB) or c7i-flex.large (4 GB), free-tier eligible; t3.small (2 GB) is the largest size AWS Academy allows."
  }
}

variable "existing_instance_profile" {
  description = "AWS Academy forbids creating IAM roles and users: give LabInstanceProfile, and no IAM resource is made."
  type        = string
  default     = ""
}

variable "allowed_cidrs" {
  description = "Who may open the site, for example [\"203.0.113.7/32\"]. The site has no HTTPS, so it is never open to everyone."
  type        = list(string)
  validation {
    condition     = length(var.allowed_cidrs) > 0 && alltrue([for c in var.allowed_cidrs : can(cidrhost(c, 0)) && try(tonumber(split("/", c)[1]) >= 16, false)])
    error_message = "Give at least one IPv4 range, /16 or narrower. 0.0.0.0/0 is refused on purpose."
  }
}

variable "auto_stop_hours" {
  description = "The server stops by itself this many hours after each start, to protect the credits."
  type        = number
  default     = 8
  validation {
    condition     = var.auto_stop_hours >= 1 && var.auto_stop_hours <= 24
    error_message = "Between 1 and 24 hours."
  }
}

variable "k3s_version" {
  type    = string
  default = "v1.34.13+k3s1"
}

variable "alert_email" {
  description = "Optional: AWS e-mails this address when 50 % and 80 % of the budget is used."
  type        = string
  default     = ""
}

variable "budget_usd" {
  type    = number
  default = 20
}
