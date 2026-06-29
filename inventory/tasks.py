import logging
from celery import shared_task
from django.core.mail import send_mail
from django.conf import settings
from .models import LowStockAlert

logger = logging.getLogger(__name__)

@shared_task(bind=True, max_retries=3, default_retry_delay=60)
def send_low_stock_email_alert(self, alert_id):
    """
    Celery background task to send an email alert to the product's supplier
    and warehouse admins when a product's stock drops below its threshold.
    """
    try:
        alert = LowStockAlert.objects.select_related('product', 'product__supplier').get(id=alert_id)
    except LowStockAlert.DoesNotExist:
        logger.error(f"LowStockAlert with id {alert_id} not found.")
        return

    product = alert.product
    supplier = product.supplier

    subject = f"[ALERT] Low Stock Notification: {product.name} ({product.sku})"
    
    # Constructing a premium HTML/text message
    text_message = (
        f"Hello {supplier.name},\n\n"
        f"This is an automated notification from the Warehouse Management System.\n"
        f"The stock level for the following item has fallen below the safety threshold:\n\n"
        f"Product Name: {product.name}\n"
        f"SKU: {product.sku}\n"
        f"Current Stock: {alert.current_quantity}\n"
        f"Minimum Threshold: {alert.threshold}\n\n"
        f"Please prepare a replenishment order for this product as soon as possible.\n\n"
        f"Best Regards,\n"
        f"Warehouse Operations Team"
    )
    
    html_message = (
        f"<div style='font-family: Arial, sans-serif; padding: 20px; color: #333; max-width: 600px; border: 1px solid #ddd; border-radius: 8px;'>"
        f"<h2 style='color: #d9534f;'>Low Stock Alert</h2>"
        f"<p>Hello <strong>{supplier.name}</strong>,</p>"
        f"<p>This is an automated notification from the Warehouse Management System. The stock level for the following item has fallen below the safety threshold:</p>"
        f"<table style='width: 100%; border-collapse: collapse; margin-top: 15px; margin-bottom: 15px;'>"
        f"  <tr style='background-color: #f9f9f9;'><td style='padding: 8px; border: 1px solid #ddd; font-weight: bold;'>Product Name</td><td style='padding: 8px; border: 1px solid #ddd;'>{product.name}</td></tr>"
        f"  <tr><td style='padding: 8px; border: 1px solid #ddd; font-weight: bold;'>SKU</td><td style='padding: 8px; border: 1px solid #ddd;'>{product.sku}</td></tr>"
        f"  <tr style='background-color: #f9f9f9;'><td style='padding: 8px; border: 1px solid #ddd; font-weight: bold;'>Current Stock</td><td style='padding: 8px; border: 1px solid #ddd; color: #d9534f; font-weight: bold;'>{alert.current_quantity}</td></tr>"
        f"  <tr><td style='padding: 8px; border: 1px solid #ddd; font-weight: bold;'>Minimum Threshold</td><td style='padding: 8px; border: 1px solid #ddd;'>{alert.threshold}</td></tr>"
        f"</table>"
        f"<p>Please prepare a replenishment order for this product as soon as possible.</p>"
        f"<hr style='border: none; border-top: 1px solid #eee; margin-top: 20px;'>"
        f"<p style='font-size: 12px; color: #777;'>Best Regards,<br>Warehouse Operations Team</p>"
        f"</div>"
    )

    recipient_list = [supplier.contact_email]
    
    # Append admin/warehouse contact if desired (e.g. from settings)
    # recipient_list.append('admin@warehouse.com')

    try:
        send_mail(
            subject=subject,
            message=text_message,
            from_email=settings.EMAIL_FROM_ADDRESS,
            recipient_list=recipient_list,
            html_message=html_message,
            fail_silently=False,
        )
        
        # Update alert status
        alert.status = 'SENT'
        alert.save()
        logger.info(f"Successfully sent low stock email alert for product {product.sku} to {supplier.contact_email}")
        return f"Email sent successfully to {supplier.contact_email}"
        
    except Exception as exc:
        logger.error(f"Error sending stock alert email: {exc}. Retrying...")
        # Retry task in case of transient SMTP errors
        raise self.retry(exc=exc)
