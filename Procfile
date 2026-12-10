web: python -m scripts.postgres check && gunicorn app:app --bind 0.0.0.0:$PORT --forwarded-allow-ips='*' --workers 1 --threads 4 --timeout 30
