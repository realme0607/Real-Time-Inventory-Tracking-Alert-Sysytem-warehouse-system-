from django.db.models.signals import post_save
from django.dispatch import receiver
from django.db import transaction
from .models import StockTransaction, LowStockAlert

@receiver(post_save, sender=StockTransaction)
def handle_stock_transaction(sender, instance, created, **kwargs):
    if created:
        product = instance.product
        with transaction.atomic():
            # Apply transaction quantity to product stock
            if instance.transaction_type == 'IN':
                product.quantity += instance.quantity
            elif instance.transaction_type == 'OUT':
                product.quantity -= instance.quantity
            
            # Save the updated quantity
            product.save()

            # Check if quantity is below the minimum threshold
            if product.quantity < product.minimum_stock_level:
                # Auto-generate a Low Stock Alert
                alert = LowStockAlert.objects.create(
                    product=product,
                    threshold=product.minimum_stock_level,
                    current_quantity=product.quantity,
                    status='PENDING'
                )
                
                # Trigger Celery task to send asynchronous email notification
                from .tasks import send_low_stock_email_alert
                send_low_stock_email_alert.delay(alert.id)
